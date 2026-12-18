import { CircleCheck, CircleX, Info, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import type { ReactNode, Ref } from 'react';
import { Icon } from './Icon';

export type AlertTone = 'info' | 'success' | 'warning' | 'danger';

export interface AlertProps {
  /** Status colour family. Defaults to `info`. */
  tone?: AlertTone;
  /** Optional bold title before the message. */
  title?: ReactNode;
  /** Shows a "Cerrar aviso" button that calls this handler. */
  onDismiss?: () => void;
  /**
   * Announces the alert when it appears (`alert` for danger and warning, `status` otherwise). Defaults to true. Set it
   * to false for a notice that is already on the page when it loads: it then has no role and is read in page order.
   */
  live?: boolean;
  /** Lets a screen move the focus to the alert after a failed action (use with `tabIndex={-1}`). */
  ref?: Ref<HTMLDivElement>;
  tabIndex?: number;
  className?: string;
  children?: ReactNode;
}

/** Non-colour cue per tone (WCAG 1.4.1): a distinct glyph shape. */
const ICONS: Record<AlertTone, LucideIcon> = {
  info: Info,
  success: CircleCheck,
  warning: TriangleAlert,
  danger: CircleX,
};

export function Alert({
  tone = 'info',
  title,
  onDismiss,
  live = true,
  ref,
  tabIndex,
  className,
  children,
}: AlertProps) {
  const urgent = tone === 'danger' || tone === 'warning';

  return (
    <div
      ref={ref}
      tabIndex={tabIndex}
      className={['ui-alert', `ui-alert--${tone}`, className].filter(Boolean).join(' ')}
      role={live ? (urgent ? 'alert' : 'status') : undefined}
    >
      <Icon className="ui-alert__icon" icon={ICONS[tone]} size={24} />
      <div className="ui-alert__content">
        {title && <p className="ui-alert__title">{title}</p>}
        {children !== undefined && <div className="ui-alert__message">{children}</div>}
      </div>
      {onDismiss && (
        <button type="button" className="ui-alert__dismiss" aria-label="Cerrar aviso" onClick={onDismiss}>
          <Icon icon={X} />
        </button>
      )}
    </div>
  );
}
