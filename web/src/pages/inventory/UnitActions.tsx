import { useQuery } from '@tanstack/react-query';
import type { ApiResponse } from '@yawar/shared';
import { COLD_CHAIN_PAGE_SIZE_MAX, listFridges } from '@yawar/shared/coldChain';
import { discardUnit, etagOf, quarantineUnit, releaseUnit, STAFF_DISCARD_REASONS, type Unit } from '@yawar/shared/inventory';
import {
  discardOf,
  EMPTY_DISCARD_DRAFT,
  EMPTY_RELEASE_DRAFT,
  namedFields,
  releaseNeedsBloodType,
  SERVER_FIELD_ERROR,
  toReleaseRequest,
  validateDiscard,
  validateRelease,
  type DiscardDraft,
  type DiscardErrors,
  type ReleaseDraft,
  type ReleaseErrors,
} from '@yawar/shared/inventoryDraft';
import { inventoryFailure, inventoryFailureText, logClientBug, needsReload, needsSignIn, type InventoryFailure } from '@yawar/shared/inventoryFailure';
import { bloodTypeText, shortId, staffDiscardReasonOptions, unitActionsOf } from '@yawar/shared/inventoryView';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useLocation } from 'react-router';
import { useApi } from '../../api/context';
import { useAuth } from '../../auth/context';
import { Alert, Button, Modal, Select, TextInput } from '../../ui';
import { READ_RETRY } from '../readRetry';
import { useRetryWait } from './useInventory';
import { ACTION_DESCRIPTION, ACTION_LABEL, ACTION_PENDING_LABEL, BLOOD_TYPE_OPTIONS, type UnitAction } from './inventoryText';

/** How each write is named in the log of a client bug (428: the request went without If-Match). */
const OPERATION: Readonly<Record<UnitAction, string>> = {
  release: 'POST /units/{id}/release',
  quarantine: 'PATCH /units/{id}/state (QUARANTINE)',
  discard: 'PATCH /units/{id}/state (DISCARDED)',
};

const REASON_OPTIONS = staffDiscardReasonOptions(STAFF_DISCARD_REASONS);

export interface UnitActionDialogProps {
  action: UnitAction;
  /** The unit as last read, and the ETag of that read: every write sends it in If-Match. */
  response: ApiResponse<Unit>;
  onClose: () => void;
  /** The write worked: the answer carries the unit and its NEW ETag. */
  onDone: (action: UnitAction, response: ApiResponse<Unit>) => void;
  /** Reads the unit again; resolves with the fresh unit, or undefined when the read failed. */
  onReload: () => Promise<Unit | undefined>;
  /** After a reload the unit no longer admits the action: the dialog closes and the page says why. */
  onGone: (failure: InventoryFailure) => void;
}

/**
 * The three writes of a unit, for logistics staff only: release (with the blood type the first time, and the fridge), quarantine
 * and discard (with its mandatory reason and an optional note). The dialog is the confirmation: nothing is sent before its
 * button. While the request is out the dialog cannot be dismissed and the button ignores a second press.
 *
 * A rejection that means the copy on screen is old makes the unit be read again before anything else; when the fresh unit no
 * longer admits the action, the dialog closes and the page explains. The answers of the API Gateway decide what the dialog
 * offers next: sign in again (401), nothing (403), the same button after the wait (429), the same button (503).
 */
export function UnitActionDialog({ action, response, onClose, onDone, onReload, onGone }: UnitActionDialogProps) {
  const api = useApi();
  const { login } = useAuth();
  const { pathname } = useLocation();
  const unit = response.data;
  const [release, setRelease] = useState<ReleaseDraft>(EMPTY_RELEASE_DRAFT);
  const [releaseErrors, setReleaseErrors] = useState<ReleaseErrors>({});
  const [discard, setDiscard] = useState<DiscardDraft>(EMPTY_DISCARD_DRAFT);
  const [discardErrors, setDiscardErrors] = useState<DiscardErrors>({});
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<InventoryFailure>();
  const sending = useRef(false);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const wait = useRetryWait(failure);

  // The fridges come from ms-cold-chain, whose reads are for logistics: the only role that reaches this dialog.
  const fridges = useQuery({
    queryKey: ['cold-chain', 'fridges', 'release-options'],
    queryFn: ({ signal }) => listFridges(api, { page: 0, size: COLD_CHAIN_PAGE_SIZE_MAX, signal }),
    enabled: action === 'release',
    staleTime: 60_000,
    ...READ_RETRY,
  });

  // A dialog that takes something away opens on «Cancelar», so Enter by habit does not change a unit.
  useEffect(() => {
    if (action !== 'release') cancelButton.current?.focus();
  }, [action]);

  /** Marks the fields a 400 names, unless the form already says something about them. */
  const markServerFields = (failed: InventoryFailure) => {
    const fields = failed.fields ?? [];
    if (fields.length === 0) return;
    const marks = <Name extends string>(names: readonly Name[]) => Object.fromEntries(namedFields(fields, names).map((name) => [name, SERVER_FIELD_ERROR])) as Partial<Record<Name, string>>;
    if (action === 'release') setReleaseErrors((current) => ({ ...marks(['bloodType', 'fridgeId']), ...current }));
    if (action === 'discard') setDiscardErrors((current) => ({ ...marks(['reason', 'note']), ...current }));
  };

  const validate = (): boolean => {
    if (action === 'release') {
      const errors = validateRelease(release, unit);
      setReleaseErrors(errors);
      return Object.keys(errors).length === 0;
    }
    if (action === 'discard') {
      const errors = validateDiscard(discard);
      setDiscardErrors(errors);
      return Object.keys(errors).length === 0;
    }
    return true;
  };

  const send = (): Promise<ApiResponse<Unit>> => {
    const etag = etagOf(response);
    if (action === 'release') return releaseUnit(api, unit.id, toReleaseRequest(release), etag);
    if (action === 'discard') {
      const { reason, note } = discardOf(discard);
      return discardUnit(api, unit.id, reason, note, etag);
    }
    return quarantineUnit(api, unit.id, etag);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (sending.current || wait > 0 || !validate()) return;
    sending.current = true;
    setPending(true);
    setFailure(undefined);
    try {
      onDone(action, await send());
    } catch (error) {
      const failed = inventoryFailure(error, { write: true });
      logClientBug(failed, OPERATION[action]);
      if (needsReload(failed)) {
        const fresh = await onReload();
        if (fresh && !unitActionsOf(fresh)[action]) {
          onGone(failed);
          return;
        }
      }
      markServerFields(failed);
      setFailure(failed);
    } finally {
      sending.current = false;
      setPending(false);
    }
  };

  const dismiss = () => {
    if (!pending) onClose();
  };

  const text = failure ? inventoryFailureText(failure, 'unit') : undefined;
  const signIn = failure !== undefined && needsSignIn(failure);
  const forbidden = failure?.kind === 'forbidden';
  const needsType = releaseNeedsBloodType(unit);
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
            {forbidden ? 'Cerrar' : 'Cancelar'}
          </Button>
          {signIn && <Button onClick={() => void login(pathname)}>Ingresar de nuevo</Button>}
          {!signIn && !forbidden && (
            <Button type="submit" form={formId} variant={action === 'release' ? 'primary' : 'danger'} loading={pending} disabled={wait > 0}>
              {wait > 0 ? `Reintentar en ${wait} s` : pending ? ACTION_PENDING_LABEL[action] : ACTION_LABEL[action]}
            </Button>
          )}
        </>
      }
    >
      {text && (
        <Alert tone="danger" title={text.title}>
          {text.detail && <p>{text.detail}</p>}
        </Alert>
      )}

      <form id={formId} className="inv-form" noValidate onSubmit={(event) => void submit(event)}>
        {action === 'release' && (
          <>
            <Select
              label="Tipo de sangre"
              required={needsType}
              hint={needsType ? 'La unidad aún no tiene tipo de sangre: confírmalo para liberarla.' : `Tipo actual: ${bloodTypeText(unit.bloodType)}. Déjalo así para mantenerlo.`}
              value={release.bloodType}
              error={releaseErrors.bloodType}
              disabled={pending}
              onChange={(event) => setRelease({ ...release, bloodType: event.target.value })}
            >
              <option value="">{needsType ? 'Elige el tipo de sangre' : 'Mantener el tipo actual'}</option>
              {BLOOD_TYPE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
            {fridges.isError ? (
              <p className="donor-note">No pudimos leer los refrigeradores. Puedes liberar la unidad sin indicar uno.</p>
            ) : (
              <Select
                label="Refrigerador"
                hint="Opcional. Sin elegir, se mantiene el que ya tenga la unidad."
                value={release.fridgeId}
                error={releaseErrors.fridgeId}
                disabled={pending || fridges.isPending}
                onChange={(event) => setRelease({ ...release, fridgeId: event.target.value })}
              >
                <option value="">{fridges.isPending ? 'Cargando refrigeradores…' : 'Sin cambios'}</option>
                {(fridges.data?.data.items ?? []).map((fridge) => (
                  <option key={fridge.id} value={fridge.id}>
                    {fridge.label}
                  </option>
                ))}
              </Select>
            )}
          </>
        )}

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
