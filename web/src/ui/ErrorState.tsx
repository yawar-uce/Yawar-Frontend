import type { ReactNode } from 'react';
import { Button } from './Button';

export interface ErrorStateProps {
  /** Defaults to "No pudimos cargar la información". */
  title?: ReactNode;
  detail?: ReactNode;
  /** When set, a "Reintentar" button calls it. */
  onRetry?: () => void;
  className?: string;
}

export function ErrorState({
  title = 'No pudimos cargar la información',
  detail,
  onRetry,
  className,
}: ErrorStateProps) {
  return (
    <div className={['ui-state', 'ui-error', className].filter(Boolean).join(' ')} role="alert">
      <p className="ui-state__title">{title}</p>
      {detail && <p className="ui-state__detail">{detail}</p>}
      {onRetry && (
        <div className="ui-state__action">
          <Button variant="secondary" onClick={onRetry}>
            Reintentar
          </Button>
        </div>
      )}
    </div>
  );
}
