import { createRequest, MAX_QUANTITY, REQUEST_PRIORITIES } from '@yawar/shared/distribution';
import { ownRequestsOnly } from '@yawar/shared/distributionAccess';
import { EMPTY_REQUEST_DRAFT, toCreateRequest, validateRequestDraft, type RequestDraft, type RequestDraftErrors } from '@yawar/shared/distributionDraft';
import { distributionFailure, distributionFailureText, type DistributionFailure } from '@yawar/shared/distributionFailure';
import { priorityText } from '@yawar/shared/distributionView';
import { HOSPITALS } from '@yawar/shared/hospitals';
import { idempotencyKey } from '@yawar/shared';
import { logClientBug, needsSignIn } from '@yawar/shared/inventoryFailure';
import { unitsText } from '@yawar/shared/inventoryView';
import { useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useApi } from '../api/context';
import { useAuth } from '../auth/context';
import { Alert, Button, Modal, Select, TextInput } from '../ui';
import { InventoryFrame } from './inventory/InventoryFrame';
import { BLOOD_TYPE_OPTIONS, COMPONENT_OPTIONS, SOLD_OUT } from './inventory/inventoryText';
import { CriticalMark } from './inventory/UnitBits';
import { useInventoryCache, useRetryWait, useRoles, useStock } from './inventory/useInventory';
import { NEW_REQUEST_PATH, requestPath, REQUESTS_PATH, TITLE_NEW, TITLE_NEW_FOR_HOSPITAL, type SettleState } from './requests/requestsText';
import { useRequestCache } from './requests/useRequests';

const PRIORITY_OPTIONS = REQUEST_PRIORITIES.map((value) => ({ value, label: priorityText(value) }));
const HOSPITAL_OPTIONS = HOSPITALS.map(({ code, name }) => ({ value: code, label: name }));

/**
 * «Nueva solicitud de sangre» (POST /requests) for a hospital, or «Registrar solicitud para un hospital» for logistics, which
 * also chooses the hospital; a hospital never sends one, the service takes it from its account. The stock of the chosen blood is only a reference: the service
 * reserves later. Each content has its own Idempotency-Key: sending the same one again after a lost answer never asks twice, and a
 * changed form is another request, with another key.
 */
export function StaffRequestForm() {
  const api = useApi();
  const { login } = useAuth();
  const navigate = useNavigate();
  const { store } = useRequestCache();
  const { refresh } = useInventoryCache();
  const stock = useStock({});
  const forHospital = !ownRequestsOnly(useRoles());
  /** The key of each content this form has sent. */
  const keys = useRef(new Map<string, string>());
  const [draft, setDraft] = useState<RequestDraft>(EMPTY_REQUEST_DRAFT);
  const [errors, setErrors] = useState<RequestDraftErrors>({});
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<DistributionFailure>();
  const sending = useRef(false);
  const wait = useRetryWait(failure);

  const send = async () => {
    if (sending.current) return;
    sending.current = true;
    setPending(true);
    setFailure(undefined);
    try {
      const body = toCreateRequest(draft, forHospital);
      const content = JSON.stringify(body);
      const key = keys.current.get(content) ?? idempotencyKey();
      keys.current.set(content, key);
      const response = await createRequest(api, body, key);
      store(response);
      void navigate(requestPath(response.data.id), { replace: true, state: { settle: true } satisfies SettleState });
    } catch (error) {
      const failed = distributionFailure(error, { write: true });
      logClientBug(failed, 'POST /requests');
      setErrors(Object.fromEntries(failed.fields.map((field) => [field, failed.detail])));
      setFailure(failed);
    } finally {
      sending.current = false;
      setPending(false);
      setConfirming(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const found = validateRequestDraft(draft, forHospital);
    setErrors(found);
    if (wait > 0 || Object.keys(found).length > 0) return;
    if (draft.priority === 'EMERGENCY') setConfirming(true);
    else void send();
  };

  /** The props every field shares. */
  const field = (name: keyof RequestDraft) => ({
    required: true,
    value: draft[name],
    error: errors[name],
    disabled: pending,
    onChange: (event: { target: { value: string } }) => setDraft({ ...draft, [name]: event.target.value }),
  });
  const select = (name: keyof RequestDraft, label: string, options: ReadonlyArray<{ value: string; label: string }>) => (
    <Select label={label} {...field(name)}>
      <option value="">Elige una opción</option>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </Select>
  );

  const lines = stock.data?.data.items.filter((line) => line.bloodType === draft.bloodType && line.component === draft.component) ?? [];
  const available = lines.reduce((sum, line) => sum + line.available, 0);
  const text =
    failure?.kind === 'unknown-outcome'
      ? { title: 'No sabemos si la solicitud se registró.', detail: 'Si la envías de nuevo sin cambios, no se duplicará. Si cambias algún dato, será otra solicitud.' }
      : failure && distributionFailureText(failure);

  return (
    <InventoryFrame
      title={forHospital ? TITLE_NEW_FOR_HOSPITAL : TITLE_NEW}
      back={{ to: REQUESTS_PATH, label: forHospital ? 'Volver a la bandeja de solicitudes' : 'Volver a mis solicitudes' }}
      note="Las existencias son una referencia: las unidades se reservan después de enviar la solicitud, todas o ninguna."
      status={pending ? 'Enviando la solicitud…' : ''}
      loading={pending}
      updatedAt={stock.data ? stock.dataUpdatedAt : 0}
      dataAgeSeconds={stock.data?.dataAgeSeconds}
      refreshing={stock.isFetching}
      onRefresh={() => void refresh()}
    >
      {text && (
        <Alert tone="danger" title={text.title}>
          {text.detail && <p>{text.detail}</p>}
          {failure?.kind === 'already-sent' && <Link to={REQUESTS_PATH}>Ver las solicitudes</Link>}
        </Alert>
      )}

      <form className="inv-form" noValidate onSubmit={submit}>
        {forHospital && select('hospitalCode', 'Hospital', HOSPITAL_OPTIONS)}
        {select('bloodType', 'Tipo de sangre', BLOOD_TYPE_OPTIONS)}
        {select('component', 'Componente', COMPONENT_OPTIONS)}
        {stock.isError && !stock.data && <p>No pudimos leer las existencias. Puedes enviar la solicitud igual.</p>}
        {stock.data && draft.bloodType && draft.component && (
          <p>
            <span>Disponible en la red: {available === 0 ? SOLD_OUT : unitsText(available)}</span> {lines.some((line) => line.critical) && <CriticalMark />}
          </p>
        )}
        <TextInput label="Cantidad de unidades" hint={`De 1 a ${MAX_QUANTITY}.`} inputMode="numeric" {...field('quantity')} />
        {select('priority', 'Prioridad', PRIORITY_OPTIONS)}
        {failure && needsSignIn(failure) ? (
          <Button onClick={() => void login(NEW_REQUEST_PATH)}>Ingresar de nuevo</Button>
        ) : (
          failure?.kind !== 'already-sent' && (
            <Button type="submit" loading={pending} disabled={wait > 0}>
              {wait > 0 ? `Reintentar en ${wait} s` : 'Enviar solicitud'}
            </Button>
          )
        )}
      </form>

      {confirming && (
        <Modal
          open
          onClose={() => !pending && setConfirming(false)}
          title="¿Es una emergencia?"
          closeLabel="Cerrar diálogo"
          closeDisabled={pending}
          description="Se atenderá antes que las demás solicitudes. Confírmala solo si es una emergencia."
          footer={
            <>
              <Button variant="secondary" disabled={pending} onClick={() => setConfirming(false)}>
                Volver
              </Button>
              <Button variant="danger" loading={pending} onClick={() => void send()}>
                Confirmar emergencia
              </Button>
            </>
          }
        />
      )}
    </InventoryFrame>
  );
}
