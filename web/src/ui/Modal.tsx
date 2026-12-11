import { useEffect, useId, useRef, type MouseEvent, type ReactNode } from 'react';

export interface ModalProps {
  open: boolean;
  /** Called on Esc, backdrop click and the "Cerrar" button. The parent must set `open` to false. */
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  /** Action buttons, rendered at the end of the dialog. */
  footer?: ReactNode;
  className?: string;
  children?: ReactNode;
}

export function Modal({ open, onClose, title, description, footer, className, children }: ModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        // jsdom (and very old browsers) may lack showModal; fall back to the plain open attribute.
        if (typeof dialog.showModal === 'function') dialog.showModal();
        else dialog.setAttribute('open', '');
      }
      document.body.classList.add('ui-modal-open');
    } else if (dialog.open) {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    }

    return () => {
      document.body.classList.remove('ui-modal-open');
    };
  }, [open]);

  // Return focus to the opener once the dialog has closed (also on unmount while open).
  useEffect(() => {
    return () => {
      const opener = openerRef.current;
      if (opener?.isConnected) opener.focus();
      openerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (open) return;
    const opener = openerRef.current;
    if (opener?.isConnected) opener.focus();
    openerRef.current = null;
  }, [open]);

  // Click on the backdrop targets the dialog element itself, not its content.
  function handleClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === event.currentTarget) onClose();
  }

  return (
    <dialog
      ref={dialogRef}
      className={['ui-modal', className].filter(Boolean).join(' ')}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onClick={handleClick}
      onCancel={(event) => {
        // Let the parent own the state: keep the dialog open until `open` becomes false.
        event.preventDefault();
        onClose();
      }}
    >
      <div className="ui-modal__panel">
        <div className="ui-modal__header">
          <h2 id={titleId} className="ui-modal__title">
            {title}
          </h2>
          <button type="button" className="ui-modal__close" aria-label="Cerrar" onClick={onClose}>
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="m6.4 5 5.6 5.6L17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6l5.6-5.6L5 6.4 6.4 5Z" />
            </svg>
          </button>
        </div>
        {description && (
          <p id={descriptionId} className="ui-modal__description">
            {description}
          </p>
        )}
        {children !== undefined && <div className="ui-modal__body">{children}</div>}
        {footer && <div className="ui-modal__footer">{footer}</div>}
      </div>
    </dialog>
  );
}
