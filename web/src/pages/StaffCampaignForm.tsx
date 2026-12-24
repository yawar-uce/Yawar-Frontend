import { useQueryClient } from '@tanstack/react-query';
import { idempotencyKey } from '@yawar/shared';
import { CAMPAIGN_BLOOD_TYPES, CAMPAIGN_DAYS_DEFAULT, CAMPAIGN_DAYS_MAX, CAMPAIGN_DAYS_MIN, createCampaign, listTemplates, type CampaignDraft } from '@yawar/shared/campaigns';
import { canManageCampaigns } from '@yawar/shared/campaignsAccess';
import { campaignsFailure, campaignsFailureText, type CampaignsFailure } from '@yawar/shared/campaignsFailure';
import { bloodTypeText } from '@yawar/shared/inventoryView';
import { useId, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useApi } from '../api/context';
import { useAuth } from '../auth/context';
import { Alert, Button, ButtonLink, Select, TextInput } from '../ui';
import { ReadError, useCampaignPoints } from './campaigns/CampaignBits';
import { campaignPath, campaignQueryKey, CAMPAIGNS_PATH, CAMPAIGNS_QUERY_KEY, NEW_CAMPAIGN_PATH, READ_ONLY_NOTE } from './campaigns/campaignsText';
import { InventoryFrame } from './inventory/InventoryFrame';
import { useRoles } from './inventory/useInventory';
import { useRead } from './useRead';
import { useRetryWait } from './useRetryWait';

const TITLE = 'Nueva campaña';
const BACK = { to: CAMPAIGNS_PATH, label: 'Volver a las campañas' };
type Field = 'bloodType' | 'pointId' | 'templateId' | 'durationDays';
type Errors = Partial<Record<Field, string>>;
const FIELDS: readonly string[] = ['bloodType', 'pointId', 'templateId', 'durationDays'] satisfies Field[];
const readFailure = (error: unknown) => campaignsFailure(error);

/** The days as a whole number of the allowed range, or nothing. */
function daysOf(written: string): number | undefined {
  const text = written.trim();
  const days = /^\d{1,3}$/.test(text) ? Number(text) : NaN;
  return days >= CAMPAIGN_DAYS_MIN && days <= CAMPAIGN_DAYS_MAX ? days : undefined;
}

/**
 * «Nueva campaña» (POST /campaigns): a blood type, one point or all of them, one of the fixed messages and the days it stays open.
 * Nobody writes the message: it is chosen and shown as it will arrive. A role that only reads gets no form.
 */
export function StaffCampaignForm() {
  return canManageCampaigns(useRoles()) ? (
    <NewCampaign />
  ) : (
    <section>
      <h1>{TITLE}</h1>
      <Alert live={false} title="Sin permiso">
        <p>{READ_ONLY_NOTE}</p>
      </Alert>
      <ButtonLink variant="secondary" to={BACK.to}>
        {BACK.label}
      </ButtonLink>
    </section>
  );
}

/**
 * The form. Each content has its own Idempotency-Key: sending the same one again after a lost answer never creates twice, and a
 * changed form is another campaign, with another key.
 */
function NewCampaign() {
  const api = useApi();
  const client = useQueryClient();
  const { login } = useAuth();
  const navigate = useNavigate();
  const points = useCampaignPoints();
  const messageTitle = useId();
  const templates = useRead(CAMPAIGNS_QUERY_KEY, ['templates'], (reader, signal) => listTemplates(reader, signal), readFailure);
  const offered = templates.data?.items ?? [];
  /** The key of each content this form has sent. */
  const keys = useRef(new Map<string, string>());
  const [bloodType, setBloodType] = useState('');
  const [pointId, setPointId] = useState('');
  const [chosen, setChosen] = useState<string>();
  const [days, setDays] = useState(String(CAMPAIGN_DAYS_DEFAULT));
  const [errors, setErrors] = useState<Errors>({});
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<CampaignsFailure>();
  const sending = useRef(false);
  const wait = useRetryWait(failure);
  // The only message is chosen already.
  const templateId = chosen ?? (offered.length === 1 ? offered[0].id : '');
  const template = offered.find(({ id }) => id === templateId);

  const send = async (draft: CampaignDraft) => {
    if (sending.current) return;
    sending.current = true;
    setPending(true);
    setFailure(undefined);
    try {
      const content = JSON.stringify(draft);
      const key = keys.current.get(content) ?? idempotencyKey();
      keys.current.set(content, key);
      const response = await createCampaign(api, draft, key);
      client.setQueryData(campaignQueryKey(response.data.id), response);
      void client.invalidateQueries({ queryKey: CAMPAIGNS_QUERY_KEY, predicate: (each) => each.queryKey[1] === 'list' });
      void navigate(campaignPath(response.data.id), { replace: true });
    } catch (error) {
      const failed = campaignsFailure(error, { write: true });
      setErrors(Object.fromEntries(failed.fields.filter((name) => FIELDS.includes(name)).map((name) => [name, failed.detail])));
      setFailure(failed);
    } finally {
      sending.current = false;
      setPending(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const durationDays = daysOf(days);
    const found: Errors = {
      ...(!bloodType && { bloodType: 'Elige el tipo de sangre.' }),
      ...(!template && { templateId: 'Elige el mensaje.' }),
      ...(durationDays === undefined && { durationDays: `Escribe un número entero de ${CAMPAIGN_DAYS_MIN} a ${CAMPAIGN_DAYS_MAX}.` }),
    };
    setErrors(found);
    if (wait > 0 || !template || durationDays === undefined || Object.keys(found).length > 0) return;
    void send({ bloodType: bloodType as CampaignDraft['bloodType'], pointId: pointId || null, templateId: template.id, durationDays });
  };

  const text =
    failure?.kind === 'unknown-outcome'
      ? { title: 'No sabemos si la campaña se creó.', detail: 'Si la envías de nuevo sin cambios, no se duplicará.' }
      : failure && campaignsFailureText(failure);

  return (
    <InventoryFrame
      title={TITLE}
      back={BACK}
      note="La campaña nace como borrador: antes de lanzarla verás a cuántas personas puede invitar."
      status={pending ? 'Creando la campaña…' : ''}
      {...templates.frame}
      loading={templates.frame.loading || pending}
    >
      {templates.failure && <ReadError failure={templates.failure} title="No pudimos cargar los mensajes" path={NEW_CAMPAIGN_PATH} onRetry={templates.retry} />}
      {text && (
        <Alert tone="danger" title={text.title}>
          {text.detail && <p>{text.detail}</p>}
          {failure?.campaignId && <Link to={campaignPath(failure.campaignId)}>Ver la campaña abierta</Link>}
        </Alert>
      )}

      {templates.data && (
        <form className="inv-form" noValidate onSubmit={submit}>
          <Select label="Tipo de sangre" required value={bloodType} error={errors.bloodType} disabled={pending} onChange={(event) => setBloodType(event.target.value)}>
            <option value="">Elige una opción</option>
            {CAMPAIGN_BLOOD_TYPES.map((value) => (
              <option key={value} value={value}>
                {bloodTypeText(value)}
              </option>
            ))}
          </Select>
          <Select label="Punto de donación" value={pointId} error={errors.pointId} disabled={pending} onChange={(event) => setPointId(event.target.value)}>
            <option value="">Todos los puntos</option>
            {points.options.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
          {points.unavailable && <p className="donor-note">No pudimos leer los puntos de donación. Puedes crear la campaña para todos los puntos.</p>}
          <Select label="Plantilla del mensaje" required value={templateId} error={errors.templateId} disabled={pending} onChange={(event) => setChosen(event.target.value)}>
            {offered.length !== 1 && <option value="">Elige una opción</option>}
            {offered.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </Select>
          {template && (
            <div role="group" aria-labelledby={messageTitle}>
              <h2 id={messageTitle}>Mensaje que recibirán</h2>
              <p>
                <strong>{template.subject}</strong>
              </p>
              <p>{template.body}</p>
              <p className="donor-note">El texto es fijo: no se puede escribir otro.</p>
            </div>
          )}
          <TextInput
            label="Días que estará abierta"
            required
            hint={`De ${CAMPAIGN_DAYS_MIN} a ${CAMPAIGN_DAYS_MAX}. Se cuentan desde el día en que la lances.`}
            inputMode="numeric"
            value={days}
            error={errors.durationDays}
            disabled={pending}
            onChange={(event) => setDays(event.target.value)}
          />
          {failure?.kind === 'session-expired' ? (
            <Button onClick={() => void login(NEW_CAMPAIGN_PATH)}>Ingresar de nuevo</Button>
          ) : (
            failure?.kind !== 'forbidden' && (
              <Button type="submit" loading={pending} disabled={wait > 0}>
                {wait > 0 ? `Reintentar en ${wait} s` : 'Crear campaña'}
              </Button>
            )
          )}
        </form>
      )}
    </InventoryFrame>
  );
}
