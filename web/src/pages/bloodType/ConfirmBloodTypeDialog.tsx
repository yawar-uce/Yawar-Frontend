import type { ReactNode } from 'react';
import { Button, Modal } from '../../ui';

export interface ConfirmBloodTypeDialogProps {
  /** Kept in memory only: it goes to the path of the API call and nowhere else (never the URL of the page). */
  donorId: string;
  /** What ties the dialog to the person: the line of the intake or the request. */
  subject: ReactNode;
  onClose: () => void;
}

/** The confirmation of the blood type of one donor (YAW-431, role recruitment). */
export function ConfirmBloodTypeDialog({ subject, onClose }: ConfirmBloodTypeDialogProps) {
  return (
    <Modal
      open
      onClose={onClose}
      title="Confirmar tipo de sangre"
      closeLabel="Cerrar diálogo"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Cancelar
        </Button>
      }
    >
      <p>{subject}</p>
    </Modal>
  );
}
