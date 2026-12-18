import type { ApiResponse } from '@yawar/shared';
import { discardUnit, etagOf, quarantineUnit, STAFF_DISCARD_REASONS, type Unit } from '@yawar/shared/inventory';
import { discardOf, EMPTY_DISCARD_DRAFT, validateDiscard, type DiscardDraft, type DiscardErrors } from '@yawar/shared/inventoryDraft';
import { shortId, staffDiscardReasonOptions } from '@yawar/shared/inventoryView';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useApi } from '../../api/context';
import { Button, Modal, Select, TextInput } from '../../ui';
import { ACTION_DESCRIPTION, ACTION_LABEL, ACTION_PENDING_LABEL, type UnitAction } from './inventoryText';

const REASON_OPTIONS = staffDiscardReasonOptions(STAFF_DISCARD_REASONS);

export interface UnitActionDialogProps {
  action: UnitAction;
  /** The unit as last read, and the ETag of that read: every write sends it in If-Match. */
  response: ApiResponse<Unit>;
  onClose: () => void;
  /** The write worked: the answer carries the unit and its NEW ETag. */
  onDone: (action: UnitAction, response: ApiResponse<Unit>) => void;
}

/**
 * The writes of a unit, for logistics staff only: quarantine, and discard with its mandatory reason and an optional note. The
 * dialog is the confirmation: nothing is sent before its button. While the
 * request is out the dialog cannot be dismissed and the button ignores a second press.
 */
export function UnitActionDialog({ action, response, onClose, onDone }: UnitActionDialogProps) {
  const api = useApi();
  const unit = response.data;
  const [discard, setDiscard] = useState<DiscardDraft>(EMPTY_DISCARD_DRAFT);
  const [discardErrors, setDiscardErrors] = useState<DiscardErrors>({});
  const [pending, setPending] = useState(false);
  const sending = useRef(false);
  const cancelButton = useRef<HTMLButtonElement>(null);

  // The dialog opens on «Cancelar», so Enter by habit does not change a unit.
  useEffect(() => {
    cancelButton.current?.focus();
  }, []);

  const validate = (): boolean => {
    if (action !== 'discard') return true;
    const errors = validateDiscard(discard);
    setDiscardErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const send = (): Promise<ApiResponse<Unit>> => {
    const etag = etagOf(response);
    if (action === 'discard') {
      const { reason, note } = discardOf(discard);
      return discardUnit(api, unit.id, reason, note, etag);
    }
    return quarantineUnit(api, unit.id, etag);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (sending.current || !validate()) return;
    sending.current = true;
    setPending(true);
    try {
      onDone(action, await send());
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
      <form id={formId} className="inv-form" noValidate onSubmit={(event) => void submit(event)}>
        {action === 'discard' && (
          <>
            <Select
              label="Motivo del descarte"
              required
              value={discard.reason}
              error={discardErrors.reason}
              disabled={pending}
              onChange={(event) => setDiscard({ ...discard, reason: event.target.value })}
            >
              <option value="">Elige un motivo</option>
              {REASON_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
            <TextInput
              label="Nota"
              hint="Opcional, máximo 200 caracteres. No escribas datos personales."
              value={discard.note}
              error={discardErrors.note}
              disabled={pending}
              onChange={(event) => setDiscard({ ...discard, note: event.target.value })}
            />
          </>
        )}
      </form>
    </Modal>
  );
}
