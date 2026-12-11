import type { ReactNode } from 'react';

export type AlertTone = 'info' | 'success' | 'warning' | 'danger';

export interface AlertProps {
  /** Status colour family. Defaults to `info`. */
  tone?: AlertTone;
  /** Optional bold title before the message. */
  title?: ReactNode;
  /** Shows a "Cerrar aviso" button that calls this handler. */
  onDismiss?: () => void;
  className?: string;
  children?: ReactNode;
}

/** Non-colour cue per tone (WCAG 1.4.1): a distinct glyph shape. */
const ICONS: Record<AlertTone, string> = {
  info: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-1 5h2v2h-2V7Zm0 4h2v6h-2v-6Z',
  success: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-2 14.4-4-4 1.4-1.4 2.6 2.6 6.6-6.6L18 8.4l-8 8Z',
  warning: 'M12 2 1 21h22L12 2Zm-1 7h2v6h-2V9Zm0 8h2v2h-2v-2Z',
  danger: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm4.2 12.8-1.4 1.4-2.8-2.8-2.8 2.8-1.4-1.4 2.8-2.8-2.8-2.8 1.4-1.4 2.8 2.8 2.8-2.8 1.4 1.4-2.8 2.8 2.8 2.8Z',
};

export function Alert({ tone = 'info', title, onDismiss, className, children }: AlertProps) {
  const urgent = tone === 'danger' || tone === 'warning';

  return (
    <div
      className={['ui-alert', `ui-alert--${tone}`, className].filter(Boolean).join(' ')}
      role={urgent ? 'alert' : 'status'}
    >
      <svg className="ui-alert__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d={ICONS[tone]} />
      </svg>
      <div className="ui-alert__content">
        {title && <p className="ui-alert__title">{title}</p>}
        {children !== undefined && <div className="ui-alert__message">{children}</div>}
      </div>
      {onDismiss && (
        <button type="button" className="ui-alert__dismiss" aria-label="Cerrar aviso" onClick={onDismiss}>
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="m6.4 5 5.6 5.6L17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6l5.6-5.6L5 6.4 6.4 5Z" />
          </svg>
        </button>
      )}
    </div>
  );
}
