import { useInfiniteQuery } from '@tanstack/react-query';
import { listDonationPoints, type PointResponse } from '@yawar/shared';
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
  Table,
  type TableColumn,
} from '../ui';
import { isTransient, needsNewSignIn, statusOf } from './donorMessages';
import {
  CLOSED_NOT_LISTED,
  editPointPath,
  NEW_POINT_PATH,
  NOTICE_TEXT,
  noticeOf,
  POINT_STATUS_LABEL,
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
function PointActions({ point }: { point: PointResponse }) {
  return (
    <div className="points-admin__actions">
      <ButtonLink variant="secondary" to={editPointPath(point.id)}>
        Editar{' '}<span className="visually-hidden">{point.name}</span>
      </ButtonLink>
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

const COLUMNS: ReadonlyArray<TableColumn<PointResponse>> = [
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
  { key: 'status', header: 'Estado', render: (point) => POINT_STATUS_LABEL[point.status] },
  { key: 'schedule', header: 'Horario (hora de Ecuador)', render: (point) => <Schedule point={point} /> },
  { key: 'actions', header: 'Acciones', render: (point) => <PointActions point={point} /> },
];

/** One point on a narrow screen: the same facts, stacked, with the actions at the bottom. */
function PointCard({ point }: { point: PointResponse }) {
  return (
    <Card
      as="article"
      className="point points-admin__card"
      headingLevel={2}
      heading={<PointName point={point} />}
      footer={<PointActions point={point} />}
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
          <dt>Estado</dt>
          <dd>{POINT_STATUS_LABEL[point.status]}</dd>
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
  const notice = noticeOf(useLocation().state);
  const [announced, setAnnounced] = useState(false);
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
    if (!notice) return undefined;
    const timer = setTimeout(() => setAnnounced(true), 100);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    const target = focusTarget.current;
    focusTarget.current = null;
    if (target === null) return;
    (document.getElementById(nameId(target)) ?? heading.current)?.focus();
  }, [focusTick]);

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
        {notice && announced && (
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
              columns={COLUMNS}
              rows={points}
              getRowKey={(point) => point.id}
              rowHeaderKey="name"
            />
          ) : (
            <ul className="points-list">
              {points.map((point) => (
                <li key={point.id}>
                  <PointCard point={point} />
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
    </div>
  );
}
