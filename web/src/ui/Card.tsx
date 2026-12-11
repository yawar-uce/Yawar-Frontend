import { useId, type ReactNode } from 'react';

export type CardHeadingLevel = 2 | 3 | 4 | 5 | 6;

export interface CardProps {
  /** Element rendered. `section` and `article` are labelled by the heading. Defaults to `div`. */
  as?: 'section' | 'article' | 'div';
  /** Optional heading text. */
  heading?: ReactNode;
  /** Heading level; pick it to fit the page outline. Defaults to 2. */
  headingLevel?: CardHeadingLevel;
  /** Optional actions area at the bottom of the card. */
  footer?: ReactNode;
  className?: string;
  children?: ReactNode;
}

export function Card({
  as: Tag = 'div',
  heading,
  headingLevel = 2,
  footer,
  className,
  children,
}: CardProps) {
  const headingId = useId();
  const Heading = `h${headingLevel}` as const;

  return (
    <Tag
      className={['ui-card', className].filter(Boolean).join(' ')}
      aria-labelledby={heading && Tag !== 'div' ? headingId : undefined}
    >
      {heading && (
        <Heading className="ui-card__heading" id={headingId}>
          {heading}
        </Heading>
      )}
      {children !== undefined && <div className="ui-card__body">{children}</div>}
      {footer && <div className="ui-card__footer">{footer}</div>}
    </Tag>
  );
}
