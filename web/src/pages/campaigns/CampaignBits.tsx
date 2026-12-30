import type { Campaign } from '@yawar/shared/campaigns';
import { campaignsFailureText, canRepeat, type CampaignsFailure } from '@yawar/shared/campaignsFailure';
import { campaignPointText, campaignStatusText } from '@yawar/shared/campaignsView';
import { useAuth } from '../../auth/context';
import { Alert, Button, ErrorState } from '../../ui';
import { usePointCatalog } from '../usePointCatalog';
import { useRetryWait } from '../useRetryWait';
import { DEMO_LABEL } from './campaignsText';

const STATUS_TONE: Readonly<Record<string, string>> = { READY: 'info', ACTIVE: 'success' };

/** The status of a campaign in words, with the colour family of the status around them (never colour alone), and «Datos ficticios». */
export function CampaignStatus({ campaign: { status, demo } }: { campaign: Pick<Campaign, 'status' | 'demo'> }) {
  return (
    <>
      <span className={`inv-badge inv-badge--${STATUS_TONE[status] ?? 'neutral'}`}>{campaignStatusText(status)}</span>
      {demo && (
        <>
          {' '}
          <span className="inv-badge inv-badge--warning">{DEMO_LABEL}</span>
        </>
      )}
    </>
  );
}

/**
 * The names of the donation points, from the public catalog of ms-appointments (one read, shared with the other screens). A point
 * the catalog does not list, or a catalog that does not answer, is «Punto no disponible»: never its id.
 */
export function useCampaignPoints() {
  const catalog = usePointCatalog();
  const points = catalog.data?.points ?? [];
  const nameOf = (id: string) => points.find((point) => point.id === id)?.name;
  return {
    pointText: (pointId: string | null | undefined) => (pointId && catalog.isPending ? 'Cargando el punto…' : campaignPointText(pointId, nameOf)),
    options: points.map(({ id, name }) => ({ value: id, label: name })),
    /** The catalog did not answer: no point can be chosen by its name. */
    unavailable: catalog.isError,
  };
}

export interface ErrorProps {
  failure: CampaignsFailure;
  /** Where signing in again returns to. */
  path: string;
}

function SignInAgain({ failure, path }: ErrorProps) {
  const { login } = useAuth();
  return failure.kind === 'session-expired' ? <Button onClick={() => void login(path)}>Ingresar de nuevo</Button> : null;
}

/** A write that failed: what happened and, after a 401, the way to sign in again. */
export function WriteError(props: ErrorProps) {
  const { title, detail } = campaignsFailureText(props.failure);
  return (
    <Alert tone="danger" title={title}>
      {detail && <p>{detail}</p>}
      <SignInAgain {...props} />
    </Alert>
  );
}

/** A read that failed: «Reintentar» only when it may pass, and never before the Retry-After of a 429. */
export function ReadError({ title, onRetry, ...props }: ErrorProps & { title: string; onRetry: () => void }) {
  const { failure } = props;
  const wait = useRetryWait(failure);
  const text = campaignsFailureText(failure);
  const said = text.detail ? `${text.title.replace(/\.$/, '')}. ${text.detail}` : text.title;
  return (
    <div className="donor-state">
      <ErrorState title={title} detail={wait > 0 ? `Podrás reintentar en ${wait} s.` : said} onRetry={canRepeat(failure) && wait === 0 ? onRetry : undefined} />
      <SignInAgain {...props} />
    </div>
  );
}
