import { Inbox } from 'lucide-react';
import type { ReactNode } from 'react';
import { Icon } from './Icon';

export interface EmptyStateProps {
  title: ReactNode;
  description?: ReactNode;
  /** Call to action, usually a Button or ButtonLink. */
  action?: ReactNode;
  /** Decorative illustration; hidden from assistive technology. */
  illustration?: ReactNode;
  className?: string;
  /** Renders the title as `<h2>`, `<h3>` or `<h4>` so it joins the page outline. Defaults to a paragraph. */
  headingLevel?: 2 | 3 | 4;
}

export function EmptyState({ title, description, action, illustration, headingLevel, className }: EmptyStateProps) {
  const Title = headingLevel ? (`h${headingLevel}` as const) : 'p';
  return (
    <div className={['ui-state', 'ui-empty', className].filter(Boolean).join(' ')}>
      {illustration ? (
        <div className="ui-state__illustration" aria-hidden="true">
          {illustration}
        </div>
      ) : (
        <Icon className="ui-state__icon" icon={Inbox} size={24} />
      )}
      <Title className="ui-state__title">{title}</Title>
      {description && <p className="ui-state__detail">{description}</p>}
      {action && <div className="ui-state__action">{action}</div>}
    </div>
  );
}
