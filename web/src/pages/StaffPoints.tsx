import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { closeDonationPoint, getDonationPoint, listDonationPoints, parseProblem, type PointResponse } from '@yawar/shared';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useLocation } from 'react-router';
import { useApi } from '../api/context';
import { useAuth } from '../auth/context';
import {
  Alert,
  Button,
  ButtonLink,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  Modal,
  Table,
  type TableColumn,
} from '../ui';
import { isTransient, needsNewSignIn, statusOf } from './donorMessages';
import {
  CLOSE_DIALOG_TITLE,
  closeDescription,
  closeFailureMessage,
  CLOSED_NOT_LISTED,
  editPointPath,
  NEW_POINT_PATH,
  NOTICE_TEXT,
  noticeOf,
  type PointsNotice,
  scheduleLines,
  staffPointsErrorMessage,
  validitySummary,
} from './pointsAdminView';
import {
  LOAD_MORE_ERROR,
  oldestDataAge,
  POINT_TYPE_LABEL,
  POINTS_PAGE_SIZE,
  POINTS_STALE_TIME_MS,
  pointsOf,
  retryDelayMs,
} from './pointsView';
import './donor.css';
import './points.css';
import './pointsAdmin.css';

/** From this width the points are a table; below it each point is a card (a table of five columns does not fit a phone). */
const WIDE_QUERY = '(min-width: 60rem)';

function subscribeWide(onChange: () => void) {
  if (typeof window.matchMedia !== 'function') return () => {};
  const query = window.matchMedia(WIDE_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

/** True on a wide screen. Where matchMedia does not exist (the tests of the logic) it is true: the table. */
function useWideScreen(): boolean {
  return useSyncExternalStore(
    subscribeWide,
    () => (typeof window.matchMedia === 'function' ? window.matchMedia(WIDE_QUERY).matches : true),
    () => true,
  );
}

type CloseHandler = (point: PointResponse) => void;

const nameId = (pointId: string) => `staff-point-${pointId}`;

/** The name of the point, a target for the focus once "Cargar más" has added points. */
function PointName({ point }: { point: PointResponse }) {
  return (
    <span id={nameId(point.id)} className="points-admin__name" tabIndex={-1}>
      {point.name}
    </span>
  );
}

/** The actions on one point. The name is part of every label, so a list of links reads "Editar Cruz Roja Quito". */
function PointActions({ point, onClose }: { point: PointResponse; onClose: CloseHandler }) {
  return (
    <div className="points-admin__actions">
      <ButtonLink variant="secondary" to={editPointPath(point.id)}>
        Editar{' '}
        <span className="visually-hidden">{point.name}</span>
      </ButtonLink>
      {point.status === 'ACTIVE' && (
        <Button variant="secondary" onClick={() => onClose(point)}>
          Cerrar punto{' '}
          <span className="visually-hidden">{point.name}</span>
        </Button>
      )}
    </div>
  );
}

function Schedule({ point }: { point: PointResponse }) {
  const lines = scheduleLines(point);
  if (lines.length === 0) return <p className="points-admin__none">Sin horario.</p>;
  return (
    <ul className="points-admin__schedule">
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}

function columnsFor(onClose: CloseHandler): ReadonlyArray<TableColumn<PointResponse>> {
  return [
  {
    key: 'name',
    header: 'Punto',
    render: (point) => (
      <>
        <PointName point={point} />
        <span className="points-admin__address">{point.address}</span>
      </>
    ),
  },
  {
    key: 'type',
    header: 'Tipo y vigencia',
    render: (point) => (
      <>
        <span className="point__type">{POINT_TYPE_LABEL[point.type]}</span>
        <span className="points-admin__address">{validitySummary(point)}</span>
      </>
    ),
  },
  { key: 'schedule', header: 'Horario (hora de Ecuador)', render: (point) => <Schedule point={point} /> },
  { key: 'actions', header: 'Acciones', render: (point) => <PointActions point={point} onClose={onClose} /> },
  ];
}

/** One point on a narrow screen: the same facts, stacked, with the actions at the bottom. */
function PointCard({ point, onClose }: { point: PointResponse; onClose: CloseHandler }) {
  return (
    <Card
      as="article"
      className="point points-admin__card"
      headingLevel={2}
      heading={<PointName point={point} />}
      footer={<PointActions point={point} onClose={onClose} />}
    >
      <p className="points-admin__address">{point.address}</p>
      <dl className="points-admin__facts">
        <div>
          <dt>Tipo</dt>
          <dd>{POINT_TYPE_LABEL[point.type]}</dd>
        </div>
        <div>
          <dt>Vigencia</dt>
          <dd>{validitySummary(point)}</dd>
        </div>
        <div>
          <dt>Horario (hora de Ecuador)</dt>
          <dd>
            <Schedule point={point} />
          </dd>
        </div>
      </dl>
    </Card>
  );
}

/** Staff screen of the donation points (HU-10): the open points, with the way to create, edit and close them. */
export function StaffPoints() {
  const api = useApi();
  const { login } = useAuth();
  const heading = useRef<HTMLHeadingElement>(null);
  const wide = useWideScreen();
  const routerNotice = noticeOf(useLocation().state);
  const queryClient = useQueryClient();
  const [announced, setAnnounced] = useState(false);
  // What happened here (a point closed): the status region is already on the page, so the text is announced as it appears.
  const [localNotice, setLocalNotice] = useState<PointsNotice | null>(null);
  const notice = localNotice ?? (announced ? routerNotice : undefined);
  // The point whose closing is being confirmed, and what that request is doing.
  const [closing, setClosing] = useState<PointResponse | null>(null);
  const [closePending, setClosePending] = useState(false);
  const [closeError, setCloseError] = useState<{ message: string; signIn: boolean } | null>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const [closedTick, setClosedTick] = useState(0);
  // Where the focus goes once "Cargar más" has added points: the first new one. Read once.
  const focusTarget = useRef<string | null>(null);
  const [focusTick, setFocusTick] = useState(0);

  const { data, error, refetch, fetchNextPage, hasNextPage, isFetchingNextPage, isFetchNextPageError } = useInfiniteQuery({
    // Under the key of the donor screen, so saving or closing a point refreshes both with one invalidation.
    queryKey: ['donation-points', 'staff'],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => listDonationPoints(api, { page: pageParam, size: POINTS_PAGE_SIZE }),
    getNextPageParam: (last) => (last.data.hasNext ? last.data.page + 1 : undefined),
    staleTime: POINTS_STALE_TIME_MS,
    retry: (failures, failure) => failures < 1 && isTransient(statusOf(failure)),
    retryDelay: (failures, failure) => retryDelayMs(failures, failure),
  });

  const points = useMemo(() => (data ? pointsOf(data.pages.map((page) => page.data)) : []), [data]);
  const age = data ? oldestDataAge(data.pages.map((page) => page.dataAgeSeconds)) : undefined;

  useEffect(() => {
    heading.current?.focus();
  }, []);

  // The region is mounted empty and filled a moment later: a region that appears with its text is not announced.
  useEffect(() => {
    if (!routerNotice) return undefined;
    const timer = setTimeout(() => setAnnounced(true), 100);
    return () => clearTimeout(timer);
  }, [routerNotice]);

  // Closing is irreversible: the focus starts on "Cancelar", the safe choice, once the dialog is open.
  useEffect(() => {
    if (closing) cancelButton.current?.focus();
  }, [closing]);

  // The row that opened the dialog is gone after a close: the focus goes to the title, where the notice is.
  useEffect(() => {
    if (closedTick > 0) heading.current?.focus();
  }, [closedTick]);

  useEffect(() => {
    const target = focusTarget.current;
    focusTarget.current = null;
    if (target === null) return;
    (document.getElementById(nameId(target)) ?? heading.current)?.focus();
  }, [focusTick]);

  function askToClose(point: PointResponse) {
    setCloseError(null);
    setClosing(point);
  }

  function dismissClose() {
    if (!closePending) setClosing(null);
  }

  /**
   * Reads the point (its data and ETag) and closes it with that read, so the version is the current one. A failure leaves
   * the dialog open with the reason; pressing the button again reads the point again.
   */
  async function confirmClose() {
    if (!closing || closePending) return;
    setClosePending(true);
    setCloseError(null);
    try {
      const current = await getDonationPoint(api, closing.id);
      if (!current.etag) throw new Error('The API sent no ETag');
      await closeDonationPoint(api, current.data, current.etag);
      await queryClient.invalidateQueries({ queryKey: ['donation-points'] });
      queryClient.removeQueries({ queryKey: ['donation-point', closing.id] });
      setClosing(null);
      setLocalNotice('closed');
      setClosedTick((tick) => tick + 1);
    } catch (failure) {
      const problem = parseProblem(failure);
      setCloseError({ message: closeFailureMessage(problem), signIn: problem.status === 401 });
      // A point that no longer exists must leave the list.
      if (problem.status === 404) void queryClient.invalidateQueries({ queryKey: ['donation-points'] });
    } finally {
      setClosePending(false);
    }
  }

  const columns = useMemo(() => columnsFor(askToClose), []);

  async function loadMore() {
    const before = points.length;
    const result = await fetchNextPage();
    const after = result.data ? pointsOf(result.data.pages.map((page) => page.data)) : [];
    if (!result.isError && after.length > before) {
      focusTarget.current = after[before].id;
      setFocusTick((tick) => tick + 1);
    }
  }

  return (
    <div className="donor-page points-page points-admin">
      <h1 ref={heading} tabIndex={-1}>
        Gestión de puntos
      </h1>
      <p>
        <Link to="/staff">Volver al portal del personal</Link>
      </p>

      {/* Mounted empty, filled after the first render, so screen readers announce what happened on the previous screen. */}
      <div role="status">
        {notice && (
          <Alert tone="success" live={false}>
            <p>{NOTICE_TEXT[notice]}</p>
          </Alert>
        )}
      </div>

      <p className="donor-note">
        Aquí ves los puntos abiertos a reservas. Los horarios son hora de Ecuador. {CLOSED_NOT_LISTED}
      </p>
      <div className="points-admin__toolbar">
        <ButtonLink to={NEW_POINT_PATH}>Nuevo punto</ButtonLink>
      </div>

      {!data && !error && <LoadingState label="Cargando los puntos…" />}

      {!data && error && (
        <div className="donor-state">
          <ErrorState
            title="No pudimos cargar los puntos"
            detail={staffPointsErrorMessage(error)}
            onRetry={isTransient(statusOf(error)) ? () => void refetch() : undefined}
          />
          {needsNewSignIn(statusOf(error)) && <Button onClick={() => void login('/staff/points')}>Ingresar de nuevo</Button>}
        </div>
      )}

      {data && (
        <>
          {age !== undefined && (
            <p className="donor-freshness" role="status">
              Actualizado hace {age} s.
            </p>
          )}

          {points.length === 0 ? (
            <EmptyState
              title="Aún no hay puntos de donación abiertos."
              description="Crea el primero con «Nuevo punto»."
            />
          ) : wide ? (
            <Table
              caption="Puntos de donación abiertos"
              captionHidden
              className="points-admin__table"
              columns={columns}
              rows={points}
              getRowKey={(point) => point.id}
              rowHeaderKey="name"
            />
          ) : (
            <ul className="points-list">
              {points.map((point) => (
                <li key={point.id}>
                  <PointCard point={point} onClose={askToClose} />
                </li>
              ))}
            </ul>
          )}

          {isFetchNextPageError && (
            <Alert tone="danger">
              <p>{LOAD_MORE_ERROR}</p>
            </Alert>
          )}
          {hasNextPage && (
            <div className="points-more">
              <Button variant="secondary" loading={isFetchingNextPage} onClick={() => void loadMore()}>
                Cargar más
              </Button>
            </div>
          )}
        </>
      )}

      <Modal
        open={closing !== null}
        onClose={dismissClose}
        title={CLOSE_DIALOG_TITLE}
        // The dialog has a "Cerrar punto" button: the X is named apart, and cannot dismiss it while the request is out.
        closeLabel="Cerrar diálogo"
        closeDisabled={closePending}
        description={closing ? closeDescription(closing.name) : undefined}
        footer={
          <>
            <Button ref={cancelButton} variant="secondary" disabled={closePending} onClick={dismissClose}>
              Cancelar
            </Button>
            <Button variant="danger" loading={closePending} onClick={() => void confirmClose()}>
              {closePending ? 'Cerrando…' : 'Cerrar punto'}
            </Button>
          </>
        }
      >
        {closeError && (
          <Alert tone="danger">
            <p>{closeError.message}</p>
            {closeError.signIn && <Button onClick={() => void login('/staff/points')}>Ingresar de nuevo</Button>}
          </Alert>
        )}
      </Modal>
    </div>
  );
}
