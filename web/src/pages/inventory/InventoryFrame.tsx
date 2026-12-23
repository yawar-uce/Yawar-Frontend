import { inventoryFailureText, isInventoryRetryable, needsSignIn, type InventoryFailure, type InventorySubject } from '@yawar/shared/inventoryFailure';
import { inventoryUpdatedText } from '@yawar/shared/inventoryView';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../../auth/context';
import { Alert, Button, ErrorState } from '../../ui';
import { useRetryWait } from './useInventory';
import '../donor.css';
import './inventory.css';

/** Re-renders now and then so «Actualizado hace N s» keeps counting. It never reads the API: it only moves the text. */
function useTicker(everyMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  return now;
}

export interface ReadErrorProps {
  failure: InventoryFailure;
  title: string;
  subject?: InventorySubject;
  /** Where signing in again returns to. */
  path: string;
  onRetry: () => void;
}

/** The titles of the services have no final full stop: one is added when a detail follows. */
const oneLine = (title: string, detail?: string) => (detail ? `${title.replace(/\.$/, '')}. ${detail}` : title);

/**
 * A failed read: the text of the service as it came (or the fixed text of a gateway answer), «Reintentar» only for a failure
 * that may pass, never before the Retry-After of a 429, and «Ingresar de nuevo» after a 401.
 */
export function ReadError({ failure, title, subject = 'stock', path, onRetry }: ReadErrorProps) {
  const { login } = useAuth();
  const wait = useRetryWait(failure);
  const text = inventoryFailureText(failure, subject);
  const detail = failure.kind === 'rate-limited' && wait > 0 ? `Podrás reintentar en ${wait} s.` : oneLine(text.title, text.detail);
  return (
    <div className="donor-state">
      <ErrorState title={title} detail={detail} onRetry={isInventoryRetryable(failure) && wait === 0 ? onRetry : undefined} />
      {needsSignIn(failure) && <Button onClick={() => void login(path)}>Ingresar de nuevo</Button>}
    </div>
  );
}

export interface InventoryFrameProps {
  title: string;
  /** Where «Volver» goes, and its words. */
  back?: { to: string; label: string };
  /** One line under the title. */
  note?: ReactNode;
  /** What the polite live region says (loading, the count of results, the outcome of a write). */
  status: string;
  loading: boolean;
  /** When what is on screen was read (ms since the epoch, 0 before any read) and how old the gateway said it was. */
  updatedAt: number;
  dataAgeSeconds?: number;
  /** A request is in flight after the first read. */
  refreshing: boolean;
  /** A refresh failed: the old answer is still on screen. */
  refreshFailed?: boolean;
  onRefresh: () => void;
  children: ReactNode;
}

/**
 * The frame every inventory screen shares: the title (focused on opening, so a screen reader starts there), the way back, the
 * live region, how old the data is and «Actualizar». Presentation only.
 */
export function InventoryFrame({
  title,
  back = { to: '/staff', label: 'Volver al portal del personal' },
  note,
  status,
  loading,
  updatedAt,
  dataAgeSeconds,
  refreshing,
  refreshFailed = false,
  onRefresh,
  children,
}: InventoryFrameProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const now = useTicker(10_000);
  const age = (dataAgeSeconds ?? 0) + (updatedAt === 0 ? 0 : Math.max(0, now - updatedAt) / 1000);

  useLayoutEffect(() => {
    heading.current?.focus();
  }, []);

  return (
    <div className="donor-page inv-page">
      <h1 ref={heading} tabIndex={-1}>
        {title}
      </h1>
      <p>
        <Link to={back.to}>{back.label}</Link>
      </p>
      {note && <p className="donor-note">{note}</p>}

      <div role="status" className="inv-status">
        <p>
          {loading && <span className="ui-loading__spinner" aria-hidden="true" />}
          {status}
        </p>
      </div>

      <div className="inv-toolbar">
        <p className="donor-freshness">{updatedAt > 0 ? inventoryUpdatedText(age) : ''}</p>
        <Button variant="secondary" loading={refreshing && !loading} onClick={onRefresh}>
          Actualizar
        </Button>
      </div>

      {refreshFailed && (
        <Alert tone="warning" title="No pudimos actualizar los datos">
          <p>Lo que ves es la última lectura. Pulsa Actualizar para intentarlo de nuevo.</p>
        </Alert>
      )}

      {children}
    </div>
  );
}
