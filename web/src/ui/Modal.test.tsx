import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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

    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).toHaveBeenCalledTimes(1);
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
