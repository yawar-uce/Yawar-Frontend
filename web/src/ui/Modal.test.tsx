import { StrictMode, useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Modal } from './Modal';

afterEach(() => {
  cleanup();
  document.body.className = '';
});

describe('Modal', () => {
  it('does not show the dialog when closed', () => {
    render(
      <Modal open={false} onClose={() => {}} title="Confirmar">
        cuerpo
      </Modal>,
    );

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.body.classList.contains('ui-modal-open')).toBe(false);
  });

  it('shows a dialog named by its title when open', () => {
    render(
      <Modal open onClose={() => {}} title="Confirmar cita">
        cuerpo
      </Modal>,
    );

    const dialog = screen.getByRole('dialog', { name: 'Confirmar cita' });
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(screen.getByRole('heading', { level: 2, name: 'Confirmar cita' })).toBeDefined();
    expect(screen.getByText('cuerpo')).toBeDefined();
  });

  it('wires the description through aria-describedby', () => {
    render(
      <Modal open onClose={() => {}} title="Título" description="Esta acción no se puede deshacer">
        x
      </Modal>,
    );

    const dialog = screen.getByRole('dialog');
    const id = dialog.getAttribute('aria-describedby');
    expect(id).toBeTruthy();
    expect(document.getElementById(id as string)?.textContent).toBe('Esta acción no se puede deshacer');
    expect(dialog.getAttribute('aria-labelledby')).toBeTruthy();
  });

  it('omits aria-describedby and the body when there is no description or children', () => {
    const { container } = render(<Modal open onClose={() => {}} title="Título" />);

    expect(screen.getByRole('dialog').hasAttribute('aria-describedby')).toBe(false);
    expect(container.querySelector('.ui-modal__body')).toBeNull();
    expect(container.querySelector('.ui-modal__footer')).toBeNull();
  });

  it('renders the footer and a custom className', () => {
    render(
      <Modal open onClose={() => {}} title="Título" footer={<button type="button">Aceptar</button>} className="wide">
        x
      </Modal>,
    );

    expect(screen.getByRole('button', { name: 'Aceptar' })).toBeDefined();
    expect(screen.getByRole('dialog').className).toBe('ui-modal wide');
  });

  it('calls onClose from the "Cerrar" button', () => {
    const onClose = vi.fn();
    render(
      <Modal open onClose={onClose} title="Título">
        x
      </Modal>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('names the X button as asked, so a dialog with a "Cerrar" action of its own can tell them apart', () => {
    const onClose = vi.fn();
    render(
      <Modal open onClose={onClose} title="Título" closeLabel="Cerrar diálogo" footer={<button type="button">Cerrar punto</button>}>
        x
      </Modal>,
    );

    expect(screen.queryByRole('button', { name: 'Cerrar' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar diálogo' }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('can disable the X button, and then it does not call onClose', () => {
    const onClose = vi.fn();
    render(
      <Modal open onClose={onClose} title="Título" closeDisabled>
        x
      </Modal>,
    );

    const close = screen.getByRole('button', { name: 'Cerrar' }) as HTMLButtonElement;
    fireEvent.click(close);

    expect(close.disabled).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('draws the close icon hidden from assistive technology', () => {
    render(
      <Modal open onClose={() => {}} title="Confirmar">
        cuerpo
      </Modal>,
    );

    const icon = screen.getByRole('button', { name: 'Cerrar' }).querySelector('svg');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
    expect(icon?.getAttribute('width')).toBe('20');
  });

  it('calls onClose on cancel (Esc) and prevents the native close', () => {
    const onClose = vi.fn();
    render(
      <Modal open onClose={onClose} title="Título">
        x
      </Modal>,
    );

    const notPrevented = fireEvent(screen.getByRole('dialog'), new Event('cancel', { bubbles: false, cancelable: true }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(notPrevented).toBe(false);
  });

  it('closes on backdrop click but not on a click inside the content', () => {
    const onClose = vi.fn();
    render(
      <Modal open onClose={onClose} title="Título">
        <p>contenido</p>
      </Modal>,
    );

    fireEvent.click(screen.getByText('contenido'));
    expect(onClose).not.toHaveBeenCalled();

    const dialog = screen.getByRole('dialog');
    fireEvent.mouseDown(dialog);
    fireEvent.click(dialog);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not close when a drag starts inside the panel and is released on the backdrop', () => {
    const onClose = vi.fn();
    render(
      <Modal open onClose={onClose} title="Título">
        <p>contenido</p>
      </Modal>,
    );
    const dialog = screen.getByRole('dialog');

    // The browser dispatches the click on the common ancestor, i.e. the dialog element.
    fireEvent.mouseDown(screen.getByText('contenido'));
    fireEvent.click(dialog);
    expect(onClose).not.toHaveBeenCalled();

    // A later real backdrop click still works.
    fireEvent.mouseDown(dialog);
    fireEvent.click(dialog);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes only the innermost modal on Esc, backdrop click and the close button', () => {
    const onCloseOuter = vi.fn();
    const onCloseInner = vi.fn();
    render(
      <Modal open onClose={onCloseOuter} title="Externo">
        <Modal open onClose={onCloseInner} title="Interno">
          x
        </Modal>
      </Modal>,
    );
    const inner = screen.getByRole('dialog', { name: 'Interno', hidden: true });

    fireEvent(inner, new Event('cancel', { bubbles: false, cancelable: true }));
    fireEvent.mouseDown(inner);
    fireEvent.click(inner);
    fireEvent.click(screen.getAllByRole('button', { name: 'Cerrar', hidden: true })[1]);

    expect(onCloseInner).toHaveBeenCalledTimes(3);
    expect(onCloseOuter).not.toHaveBeenCalled();
  });

  it('ignores a late close event of a dialog that is open again (StrictMode mounts, unmounts and mounts again)', () => {
    const onClose = vi.fn();
    render(
      <StrictMode>
        <Modal open onClose={onClose} title="Título">
          cuerpo
        </Modal>
      </StrictMode>,
    );

    // The browser fires the close of the first, programmatic close after the second mount opened the dialog again.
    const dialog = screen.getByRole('dialog');
    expect(dialog.hasAttribute('open')).toBe(true);
    fireEvent(dialog, new Event('close', { bubbles: false }));

    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeDefined();
  });

  it('releases the scroll lock, restores focus and calls onClose when the browser closes the dialog and the parent closes it', () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    function Harness() {
      const [open, setOpen] = useState(true);
      return (
        <Modal open={open} onClose={() => setOpen(false)} title="Título">
          <button type="button">Dentro</button>
        </Modal>
      );
    }
    render(<Harness />);
    screen.getByRole('button', { name: 'Dentro' }).focus();
    const dialog = screen.getByRole('dialog');

    // The browser closes the dialog (a second Esc): the parent answers by closing it.
    dialog.removeAttribute('open');
    fireEvent(dialog, new Event('close', { bubbles: false }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.body.classList.contains('ui-modal-open')).toBe(false);
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it('shows the dialog again when the browser closes it and the parent keeps it open (Chromium: a second Esc is not cancelable)', async () => {
    const onClose = vi.fn();
    render(
      <Modal open onClose={onClose} title="Título">
        <button type="button">Dentro</button>
      </Modal>,
    );
    const dialog = screen.getByRole('dialog');

    dialog.removeAttribute('open');
    fireEvent(dialog, new Event('close', { bubbles: false }));

    expect(onClose).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByRole('dialog').hasAttribute('open')).toBe(true));
    expect(document.body.classList.contains('ui-modal-open')).toBe(true);
  });

  it('shows the dialog again at once, without asking the parent, when the browser closes a closeDisabled dialog', () => {
    const onClose = vi.fn();
    render(
      <Modal open onClose={onClose} title="Título" closeDisabled>
        x
      </Modal>,
    );
    const dialog = screen.getByRole('dialog');

    dialog.removeAttribute('open');
    fireEvent(dialog, new Event('close', { bubbles: false }));

    expect(dialog.hasAttribute('open')).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
    expect(document.body.classList.contains('ui-modal-open')).toBe(true);
  });

  it('does not show a dialog again that the parent closed in answer to onClose', async () => {
    function Harness() {
      const [open, setOpen] = useState(true);
      return (
        <Modal open={open} onClose={() => setOpen(false)} title="Título">
          x
        </Modal>
      );
    }
    render(<Harness />);
    const dialog = screen.getByRole('dialog');

    dialog.removeAttribute('open');
    fireEvent(dialog, new Event('close', { bubbles: false }));
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(dialog.hasAttribute('open')).toBe(false);
    expect(document.body.classList.contains('ui-modal-open')).toBe(false);
  });

  it('ignores close events from a nested modal and does not call onClose after a normal close', () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <Modal open onClose={onClose} title="Externo">
        <Modal open onClose={() => {}} title="Interno">
          x
        </Modal>
      </Modal>,
    );
    fireEvent(screen.getByRole('dialog', { name: 'Interno', hidden: true }), new Event('close', { bubbles: true }));
    expect(onClose).not.toHaveBeenCalled();

    rerender(
      <Modal open={false} onClose={onClose} title="Externo">
        <Modal open={false} onClose={() => {}} title="Interno">
          x
        </Modal>
      </Modal>,
    );
    fireEvent(document.querySelector('dialog') as HTMLDialogElement, new Event('close'));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('keeps the scroll lock until the last of several open modals closes', () => {
    function Harness({ a, b }: { a: boolean; b: boolean }) {
      return (
        <>
          <Modal open={a} onClose={() => {}} title="A">
            x
          </Modal>
          <Modal open={b} onClose={() => {}} title="B">
            x
          </Modal>
        </>
      );
    }
    const { rerender } = render(<Harness a b />);
    expect(document.body.classList.contains('ui-modal-open')).toBe(true);

    rerender(<Harness a={false} b />);
    expect(document.body.classList.contains('ui-modal-open')).toBe(true);

    rerender(<Harness a={false} b={false} />);
    expect(document.body.classList.contains('ui-modal-open')).toBe(false);
  });

  it('returns focus to the opener when mounted already open under StrictMode', () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    const { rerender } = render(
      <StrictMode>
        <Modal open onClose={() => {}} title="Título">
          <button type="button">Dentro</button>
        </Modal>
      </StrictMode>,
    );
    expect(document.body.classList.contains('ui-modal-open')).toBe(true);
    screen.getByRole('button', { name: 'Dentro' }).focus();

    rerender(
      <StrictMode>
        <Modal open={false} onClose={() => {}} title="Título">
          <button type="button">Dentro</button>
        </Modal>
      </StrictMode>,
    );

    expect(document.activeElement).toBe(opener);
    expect(document.body.classList.contains('ui-modal-open')).toBe(false);
    opener.remove();
  });

  it('adds ui-modal-open to the body while open and removes it when closed', () => {
    const { rerender } = render(
      <Modal open onClose={() => {}} title="Título">
        x
      </Modal>,
    );
    expect(document.body.classList.contains('ui-modal-open')).toBe(true);

    rerender(
      <Modal open={false} onClose={() => {}} title="Título">
        x
      </Modal>,
    );

    expect(document.body.classList.contains('ui-modal-open')).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('removes ui-modal-open when unmounted while open', () => {
    const { unmount } = render(
      <Modal open onClose={() => {}} title="Título">
        x
      </Modal>,
    );
    expect(document.body.classList.contains('ui-modal-open')).toBe(true);

    unmount();

    expect(document.body.classList.contains('ui-modal-open')).toBe(false);
  });

  it('returns focus to the opener after closing', () => {
    function Harness({ open }: { open: boolean }) {
      return (
        <>
          <button type="button">Abrir</button>
          <Modal open={open} onClose={() => {}} title="Título">
            <button type="button">Dentro</button>
          </Modal>
        </>
      );
    }
    const { rerender } = render(<Harness open={false} />);
    const opener = screen.getByRole('button', { name: 'Abrir' });
    opener.focus();

    rerender(<Harness open />);
    screen.getByRole('button', { name: 'Dentro' }).focus();
    expect(document.activeElement).not.toBe(opener);

    rerender(<Harness open={false} />);

    expect(document.activeElement).toBe(opener);
  });

  it('returns focus to the opener when unmounted while open', () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    const { unmount } = render(
      <Modal open onClose={() => {}} title="Título">
        <button type="button">Dentro</button>
      </Modal>,
    );
    screen.getByRole('button', { name: 'Dentro' }).focus();

    unmount();

    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it('uses the native showModal and close when available', () => {
    const proto = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
    const original = { showModal: proto.showModal, close: proto.close };
    const showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    });
    const close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute('open');
    });
    proto.showModal = showModal;
    proto.close = close;
    try {
      const { rerender } = render(
        <Modal open onClose={() => {}} title="Título">
          x
        </Modal>,
      );
      expect(showModal).toHaveBeenCalledTimes(1);

      rerender(
        <Modal open={false} onClose={() => {}} title="Título">
          x
        </Modal>,
      );
      expect(close).toHaveBeenCalledTimes(1);
    } finally {
      proto.showModal = original.showModal;
      proto.close = original.close;
      if (original.showModal === undefined) delete proto.showModal;
      if (original.close === undefined) delete proto.close;
    }
  });
});
