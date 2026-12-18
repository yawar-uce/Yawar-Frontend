import type { ApiResponse } from '@yawar/shared';
import { etagOf, replaceThresholds, type Thresholds } from '@yawar/shared/inventory';
import { draftOfThresholds, isThresholdsValid, toThresholdsRequest, validateThresholds, type ThresholdRuleDraft, type ThresholdsDraft, type ThresholdsErrors } from '@yawar/shared/inventoryDraft';
import { inventoryFailure, inventoryFailureText, type InventoryFailure } from '@yawar/shared/inventoryFailure';
import { bankText } from '@yawar/shared/inventoryView';
import { useRef, useState, type FormEvent } from 'react';
import { useApi } from '../../api/context';
import { Alert, Button, Modal, Select, TextInput } from '../../ui';
import { BLOOD_TYPE_OPTIONS } from './inventoryText';
import { BankSelect } from './UnitBits';

const rulesText = (count: number) => (count === 1 ? '1 regla' : `${count} reglas`);

export interface ThresholdsEditorProps {
  /** The configuration as last read, and the ETag of that read: the PUT sends it in If-Match. */
  response: ApiResponse<Thresholds>;
  banks: { names: ReadonlyMap<string, string>; options: ReadonlyArray<{ value: string; label: string }> };
  onCancel: () => void;
  /** The PUT worked: the answer carries the stored configuration and its NEW ETag. */
  onSaved: (response: ApiResponse<Thresholds>) => void;
}

/**
 * The form of the thresholds, for administrators only. The PUT replaces the WHOLE configuration, so the form starts from
 * everything that is stored (also the rules of banks the catalogue does not list) and a dialog confirms before sending. While
 * the request is out the dialog cannot be dismissed and its button ignores a second press.
 */
export function ThresholdsEditor({ response, banks, onCancel, onSaved }: ThresholdsEditorProps) {
  const api = useApi();
  const nextKey = useRef(response.data.rules.length);
  const [draft, setDraft] = useState<ThresholdsDraft>(() => draftOfThresholds(response.data));
  const [errors, setErrors] = useState<ThresholdsErrors>({ rules: {} });
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<InventoryFailure>();
  const sending = useRef(false);

  const setRule = (key: string, change: Partial<ThresholdRuleDraft>) => setDraft((current) => ({ ...current, rules: current.rules.map((rule) => (rule.key === key ? { ...rule, ...change } : rule)) }));
  const addRule = () => {
    const key = `rule-${nextKey.current}`;
    nextKey.current += 1;
    setDraft((current) => ({ ...current, rules: [...current.rules, { key, bankId: '', bloodType: '', minimum: '' }] }));
  };
  const removeRule = (key: string) => setDraft((current) => ({ ...current, rules: current.rules.filter((rule) => rule.key !== key) }));

  const review = (event: FormEvent) => {
    event.preventDefault();
    const found = validateThresholds(draft);
    setErrors(found);
    if (isThresholdsValid(found)) setConfirming(true);
  };

  const send = async () => {
    if (sending.current) return;
    sending.current = true;
    setPending(true);
    setFailure(undefined);
    try {
      onSaved(await replaceThresholds(api, toThresholdsRequest(draft), etagOf(response)));
    } catch (error) {
      setFailure(inventoryFailure(error, { write: true }));
      setConfirming(false);
    } finally {
      sending.current = false;
      setPending(false);
    }
  };

  const dismiss = () => {
    if (!pending) setConfirming(false);
  };

  const text = failure ? inventoryFailureText(failure, 'thresholds') : undefined;

  return (
    <>
      {text && (
        <Alert tone="danger" title={text.title}>
          {text.detail && <p>{text.detail}</p>}
        </Alert>
      )}

      <form className="inv-form" noValidate onSubmit={review}>
        <TextInput
          label="Mínimo general"
          required
          inputMode="numeric"
          hint="Para toda existencia sin una regla propia. De 0 a 10000."
          value={draft.defaultMinimum}
          error={errors.defaultMinimum}
          onChange={(event) => setDraft({ ...draft, defaultMinimum: event.target.value })}
        />

        {errors.form && <Alert tone="danger" title={errors.form} />}

        {draft.rules.map((rule, index) => {
          const problems = errors.rules[rule.key] ?? {};
          return (
            <fieldset key={rule.key} className="inv-rule">
              <legend>Regla {index + 1}</legend>
              <BankSelect value={rule.bankId} options={banks.options} unknownLabel={(bankId) => bankText(bankId, banks.names)} onChange={(bankId) => setRule(rule.key, { bankId })} />
              <Select label="Tipo de sangre" required value={rule.bloodType} error={problems.bloodType} onChange={(event) => setRule(rule.key, { bloodType: event.target.value })}>
                <option value="">Elige el tipo de sangre</option>
                {BLOOD_TYPE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
              <TextInput label="Mínimo" required inputMode="numeric" value={rule.minimum} error={problems.minimum} onChange={(event) => setRule(rule.key, { minimum: event.target.value })} />
              <Button variant="secondary" onClick={() => removeRule(rule.key)}>
                Quitar regla {index + 1}
              </Button>
            </fieldset>
          );
        })}

        <div className="donor-actions">
          <Button variant="secondary" onClick={addRule}>
            Agregar regla
          </Button>
        </div>
        <div className="donor-actions">
          <Button type="submit">Guardar umbrales</Button>
          <Button variant="secondary" onClick={onCancel}>
            Cancelar
          </Button>
        </div>
      </form>

      {confirming && (
        <Modal
          open
          onClose={dismiss}
          title="Guardar umbrales"
          closeLabel="Cerrar diálogo"
          closeDisabled={pending}
          description={`Se reemplazará toda la configuración: mínimo general ${draft.defaultMinimum.trim()} y ${rulesText(draft.rules.length)}.`}
          footer={
            <>
              <Button variant="secondary" disabled={pending} onClick={dismiss}>
                Cancelar
              </Button>
              <Button loading={pending} onClick={() => void send()}>
                {pending ? 'Guardando…' : 'Reemplazar umbrales'}
              </Button>
            </>
          }
        />
      )}
    </>
  );
}
