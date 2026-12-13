import { X } from 'lucide-react';
import { useEffect, useId, useRef, type MouseEvent, type ReactNode, type SyntheticEvent } from 'react';
import { Icon } from './Icon';

export interface ModalProps {
  open: boolean;
  /**
   * Called on Esc, backdrop click, the X button and when the browser closes the dialog by itself.
   * The parent owns `open` and must set it to false; if it does not, the dialog stays closed in the
   * browser while `open` is still true.
   */
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  /** Action buttons, rendered at the end of the dialog. */
  footer?: ReactNode;
  className?: string;
  /** Accessible name of the X button (default "Cerrar"): a dialog with a "Cerrar" action of its own needs another one. */
  closeLabel?: string;
  /** Disables the X button, for a dialog that must not be dismissed while a request is out. */
  closeDisabled?: boolean;
  children?: ReactNode;
}

/** Number of open modals holding the body scroll lock; the class is removed when it reaches 0. */
let scrollLocks = 0;

function lockScroll() {
  scrollLocks += 1;
  document.body.classList.add('ui-modal-open');
}

function unlockScroll() {
  scrollLocks = Math.max(0, scrollLocks - 1);
  if (scrollLocks === 0) document.body.classList.remove('ui-modal-open');
}

export function Modal({
  open,
  onClose,
  title,
  description,
  footer,
  className,
  closeLabel = 'Cerrar',
  closeDisabled = false,
  children,
}: ModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  // Mouse went down on the dialog element itself (the backdrop), not on its content.
  const pressedOnBackdrop = useRef(false);
  // Always call the latest handler and read the latest `open` from native listeners.
  const onCloseRef = useRef(onClose);
  const openRef = useRef(open);
  const closeDisabledRef = useRef(closeDisabled);
  useEffect(() => {
    onCloseRef.current = onClose;
    openRef.current = open;
    closeDisabledRef.current = closeDisabled;
  });

  // One effect owns the whole open/close cycle so it survives StrictMode's mount-unmount-mount:
  // capture the opener, open, and on cleanup close, release the scroll lock and restore focus.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;

    let opener: HTMLElement | null = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    let locked = true;

    function release() {
      if (locked) {
        locked = false;
        unlockScroll();
      }
      if (opener?.isConnected) opener.focus();
      opener = null;
    }

    // jsdom (and very old browsers) may lack showModal; fall back to the plain open attribute.
    function show(target: HTMLDialogElement) {
      if (target.open) return;
      if (typeof target.showModal === 'function') target.showModal();
      else target.setAttribute('open', '');
    }

    let reopenTimer: ReturnType<typeof setTimeout> | undefined;

    // The browser closed the dialog by itself, not the parent. Chromium does it on a second Esc: its CloseWatcher makes that
    // one non-cancelable, so the dialog closes although the parent ignored the first onClose (a request is out). The parent
    // owns `open`: if it still wants the dialog (it is `closeDisabled`, or `open` stays true after onClose) the dialog is shown
    // again, with the scroll lock kept. If it sets `open` to false, the cleanup of this effect releases the lock and the focus.
    function handleNativeClose(event: Event) {
      if (event.target !== dialog) return;
      // The queued close event of an earlier programmatic close (StrictMode mounts, unmounts and mounts again) can reach the
      // listener of the next mount after the dialog was opened again: a dialog that is open was not closed.
      if ((event.target as HTMLDialogElement).open) return;
      if (closeDisabledRef.current) {
        show(dialog as HTMLDialogElement);
        return;
      }
      onCloseRef.current();
      // The state change of the parent is rendered by then: if `open` is still true, the parent refused to close.
      clearTimeout(reopenTimer);
      reopenTimer = setTimeout(() => {
        if (openRef.current) show(dialog as HTMLDialogElement);
      }, 0);
    }

    dialog.addEventListener('close', handleNativeClose);
    lockScroll();
    show(dialog);

    return () => {
      // Detach first so the asynchronous `close` event of this programmatic close is ignored.
      dialog.removeEventListener('close', handleNativeClose);
      clearTimeout(reopenTimer);
      if (dialog.open) {
        if (typeof dialog.close === 'function') dialog.close();
        else dialog.removeAttribute('open');
      }
      release();
    };
  }, [open]);

  // Only react to events fired on this dialog: React bubbles them through the component tree, so
  // an event from a nested Modal would otherwise close its parent as well.
  function handleMouseDown(event: MouseEvent<HTMLDialogElement>) {
    pressedOnBackdrop.current = event.target === event.currentTarget;
  }

  // A click on the backdrop targets the dialog element itself. It only counts when the press also
  // started there, so dragging a text selection out of the panel does not close the dialog.
  function handleClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.target !== event.currentTarget) return;
    event.stopPropagation();
    const startedOnBackdrop = pressedOnBackdrop.current;
    pressedOnBackdrop.current = false;
    if (startedOnBackdrop) onClose();
  }

  function handleCancel(event: SyntheticEvent<HTMLDialogElement>) {
    if (event.target !== event.currentTarget) return;
    event.stopPropagation();
    // Let the parent own the state: keep the dialog open until `open` becomes false.
    event.preventDefault();
    onClose();
  }

  return (
    <dialog
      ref={dialogRef}
      className={['ui-modal', className].filter(Boolean).join(' ')}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onMouseDown={handleMouseDown}
      onClick={handleClick}
      onCancel={handleCancel}
    >
      <div className="ui-modal__panel">
        <div className="ui-modal__header">
          <h2 id={titleId} className="ui-modal__title">
            {title}
          </h2>
          <button type="button" className="ui-modal__close" aria-label={closeLabel} disabled={closeDisabled} onClick={onClose}>
            <Icon icon={X} />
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
