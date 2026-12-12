import { CircleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from './Button';
import { Icon } from './Icon';

export interface ErrorStateProps {
  /** Defaults to "No pudimos cargar la información". */
  title?: ReactNode;
  detail?: ReactNode;
  /** When set, a "Reintentar" button calls it. */
  onRetry?: () => void;
  className?: string;
  /** Renders the title as `<h2>`, `<h3>` or `<h4>` so it joins the page outline. Defaults to a paragraph. */
  headingLevel?: 2 | 3 | 4;
}

export function ErrorState({
  title = 'No pudimos cargar la información',
  detail,
  onRetry,
  className,
  headingLevel,
}: ErrorStateProps) {
  const Title = headingLevel ? (`h${headingLevel}` as const) : 'p';
  return (
    <div className={['ui-state', 'ui-error', className].filter(Boolean).join(' ')} role="alert">
      <Icon className="ui-state__icon" icon={CircleAlert} size={24} />
      <Title className="ui-state__title">{title}</Title>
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
