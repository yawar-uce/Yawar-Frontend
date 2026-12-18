import type { ApiResponse } from '@yawar/shared';
import { etagOf, quarantineUnit, type Unit } from '@yawar/shared/inventory';
import { shortId } from '@yawar/shared/inventoryView';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useApi } from '../../api/context';
import { Button, Modal } from '../../ui';
import { ACTION_DESCRIPTION, ACTION_LABEL, ACTION_PENDING_LABEL, type UnitAction } from './inventoryText';

export interface UnitActionDialogProps {
  action: UnitAction;
  /** The unit as last read, and the ETag of that read: every write sends it in If-Match. */
  response: ApiResponse<Unit>;
  onClose: () => void;
  /** The write worked: the answer carries the unit and its NEW ETag. */
  onDone: (action: UnitAction, response: ApiResponse<Unit>) => void;
}

/**
 * The writes of a unit, for logistics staff only. The dialog is the confirmation: nothing is sent before its button. While the
 * request is out the dialog cannot be dismissed and the button ignores a second press.
 */
export function UnitActionDialog({ action, response, onClose, onDone }: UnitActionDialogProps) {
  const api = useApi();
  const unit = response.data;
  const [pending, setPending] = useState(false);
  const sending = useRef(false);
  const cancelButton = useRef<HTMLButtonElement>(null);

  // The dialog opens on «Cancelar», so Enter by habit does not change a unit.
  useEffect(() => {
    cancelButton.current?.focus();
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (sending.current) return;
    sending.current = true;
    setPending(true);
    try {
      onDone(action, await quarantineUnit(api, unit.id, etagOf(response)));
    } finally {
      sending.current = false;
      setPending(false);
    }
  };

  const dismiss = () => {
    if (!pending) onClose();
  };

  const formId = `unit-action-${action}`;

  return (
    <Modal
      open
      onClose={dismiss}
      title={`${ACTION_LABEL[action]} ${shortId(unit.id)}`}
      closeLabel="Cerrar diálogo"
      closeDisabled={pending}
      description={ACTION_DESCRIPTION[action]}
      footer={
        <>
          <Button ref={cancelButton} variant="secondary" disabled={pending} onClick={dismiss}>
            Cancelar
          </Button>
          <Button type="submit" form={formId} variant="danger" loading={pending}>
            {pending ? ACTION_PENDING_LABEL[action] : ACTION_LABEL[action]}
          </Button>
        </>
      }
    >
      <form id={formId} className="inv-form" noValidate onSubmit={(event) => void submit(event)} />
    </Modal>
  );
}
