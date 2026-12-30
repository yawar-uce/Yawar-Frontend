import { downloadReport, type Dataset, type ReportFormat } from '@yawar/shared/analytics';
import { analyticsFailure, type AnalyticsFailure } from '@yawar/shared/analyticsFailure';
import { defaultPeriod, periodError, periodErrorText } from '@yawar/shared/analyticsPeriod';
import { ecuadorDayKey } from '@yawar/shared';
import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useApi } from '../api/context';
import { Alert, Button, TextInput } from '../ui';
import { ReadError } from './analytics/AnalyticsBits';
import { ANALYTICS_PATH, REPORTS_PATH, TITLE_REPORTS } from './analytics/analyticsText';
import './analytics/analytics.css';
import './donor.css';
import './inventory/inventory.css';

const DATASETS: ReadonlyArray<[Dataset, string]> = [
  ['REAL', 'Datos reales'],
  ['DEMO', 'Datos ficticios'],
];
const FORMATS: ReadonlyArray<[ReportFormat, string]> = [
  ['csv', 'CSV (hoja de cálculo)'],
  ['pdf', 'PDF (para imprimir)'],
];

interface Draft {
  from: string;
  to: string;
  dataset: Dataset;
  format: ReportFormat;
}

interface Outcome {
  /** Why the period cannot be asked for. */
  invalid?: string;
  failure?: AnalyticsFailure;
  /** The name of the file that was handed over. */
  saved?: string;
  /** The file arrived and the device could not save it. */
  unsaved?: boolean;
}

/**
 * «Reportes de indicadores» (GET /analytics/reports) for recruitment, logistics, administration and audit: the figures of the
 * dashboard of a period as a CSV or a PDF file. The period is checked here first (both dates, in order, not in the future, 366
 * days at most), so a request the service would refuse never leaves. The file takes the way of the other downloads (`saveFile`):
 * nothing is kept afterwards. Nothing is read on opening, so there is no «Actualizar».
 */
export function StaffReports() {
  const api = useApi();
  const heading = useRef<HTMLHeadingElement>(null);
  const [draft, setDraft] = useState<Draft>(() => ({ ...defaultPeriod(new Date()), dataset: 'REAL', format: 'csv' }));
  const [{ invalid, failure, saved, unsaved }, setOutcome] = useState<Outcome>({});
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);

  useLayoutEffect(() => {
    heading.current?.focus();
  }, []);

  /** What was said about the form before is no longer about it. */
  const change = (next: Partial<Draft>) => {
    setDraft({ ...draft, ...next });
    setOutcome({});
  };

  const send = async () => {
    if (sending.current) return;
    const error = periodError(draft, ecuadorDayKey(new Date()));
    if (error) return setOutcome({ invalid: periodErrorText(error) });
    sending.current = true;
    setBusy(true);
    setOutcome({});
    try {
      const { format, from, to, dataset } = draft;
      const [{ saveFile }, file] = await Promise.all([import('./saveFile'), downloadReport(api, { format, from, to, dataset: dataset === 'DEMO' ? dataset : undefined })]);
      // From here on the service did its part: what fails is this device.
      try {
        await saveFile(file);
        setOutcome({ saved: file.fileName });
      } catch {
        setOutcome({ unsaved: true });
      }
    } catch (caught) {
      setOutcome({ failure: analyticsFailure(caught) });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void send();
  };

  return (
    <div className="donor-page inv-page">
      <h1 ref={heading} tabIndex={-1}>
        {TITLE_REPORTS}
      </h1>
      <p>
        <Link to={ANALYTICS_PATH}>Volver al tablero</Link>
      </p>
      <p className="donor-note">Las cifras del tablero de un período, en un archivo. No incluye datos de ninguna persona.</p>

      {draft.dataset === 'DEMO' && (
        <div className="an-demo">
          <Alert tone="warning" title="Datos ficticios" live={false}>
            <p>El reporte saldrá con cifras de demostración: no describen la red real.</p>
          </Alert>
        </div>
      )}

      <form className="donor-form" aria-label="Reporte" noValidate onSubmit={submit}>
        <div className="inv-filters">
          <TextInput label="Desde" type="date" value={draft.from} error={invalid} onChange={(event) => change({ from: event.target.value })} />
          <TextInput label="Hasta" type="date" value={draft.to} onChange={(event) => change({ to: event.target.value })} />
        </div>
        <fieldset className="an-dataset">
          <legend>Datos</legend>
          {DATASETS.map(([value, label]) => (
            <label key={value}>
              <input type="radio" name="an-report-dataset" checked={draft.dataset === value} onChange={() => change({ dataset: value })} />
              {label}
            </label>
          ))}
        </fieldset>
        <fieldset className="an-dataset">
          <legend>Formato</legend>
          {FORMATS.map(([value, label]) => (
            <label key={value}>
              <input type="radio" name="an-report-format" checked={draft.format === value} onChange={() => change({ format: value })} />
              {label}
            </label>
          ))}
        </fieldset>
        <div className="donor-actions">
          <Button type="submit" loading={busy}>
            Descargar el reporte
          </Button>
        </div>
      </form>

      <div role="status">{saved && <p>Reporte descargado: {saved}</p>}</div>
      {unsaved && (
        <Alert tone="danger" title="No pudimos guardar el reporte">
          <p>El archivo llegó, pero este dispositivo no lo pudo guardar. Inténtalo de nuevo.</p>
        </Alert>
      )}
      {failure && <ReadError failure={failure} title="No pudimos generar el reporte" path={REPORTS_PATH} onRetry={() => void send()} />}
    </div>
  );
}
