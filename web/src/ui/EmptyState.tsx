import type { ReactNode } from 'react';

export interface EmptyStateProps {
  title: ReactNode;
  description?: ReactNode;
  /** Call to action, usually a Button or ButtonLink. */
  action?: ReactNode;
  /** Decorative illustration; hidden from assistive technology. */
  illustration?: ReactNode;
  className?: string;
}

export function EmptyState({ title, description, action, illustration, className }: EmptyStateProps) {
  return (
    <div className={['ui-state', 'ui-empty', className].filter(Boolean).join(' ')}>
      {illustration && (
        <div className="ui-state__illustration" aria-hidden="true">
          {illustration}
        </div>
      )}
      <p className="ui-state__title">{title}</p>
      {description && <p className="ui-state__detail">{description}</p>}
      {action && <div className="ui-state__action">{action}</div>}
    </div>
  );
}
