import { idempotencyKey } from '@yawar/shared';
import type { Dataset, TrainingRun } from '@yawar/shared/analytics';
import { analyticsFailure, analyticsFailureText, canRepeat, type AnalyticsFailure } from '@yawar/shared/analyticsFailure';
import { isRunOver, runPollDelayMs, runText } from '@yawar/shared/analyticsForecastView';
import { getTrainingRun, trainModels } from '@yawar/shared/analyticsTraining';
import { useEffect, useRef, useState } from 'react';
import { useApi } from '../../api/context';
import { useAuth } from '../../auth/context';
import { Alert, Button, Card, ErrorState, Modal } from '../../ui';

interface Training {
  /** The run the service accepted. */
  run?: TrainingRun;
  /** How many times the run was read: the wait before the next read grows with it. */
  attempt: number;
  /** The request to train was not taken. */
  refused?: AnalyticsFailure;
  /** The run could not be read: nothing reads it again until the person asks. */
  lost?: AnalyticsFailure;
}

export interface TrainPanelProps {
  dataset: Dataset;
  /** Where signing in again returns to. */
  path: string;
  /** The run ended: what is on screen may have changed. */
  onDone: () => void;
}

/**
 * Training on demand (POST /models/train), for an administrator. It asks first, sends one request with its Idempotency-Key (the
 * same one when the person asks again after a failure, so a training never starts twice) and then follows the run: it reads it
 * after 1 s, 2 s, 4 s… up to 15 s, until it ended, and never after the screen is left. Nothing is pushed by the server yet, and
 * this is the one place that reads again by itself: the run is the person's own request and lasts seconds.
 */
export function TrainPanel({ dataset, path, onDone }: TrainPanelProps) {
  const api = useApi();
  const { login } = useAuth();
  const [asking, setAsking] = useState(false);
  const [{ run, attempt, refused, lost }, setTraining] = useState<Training>({ attempt: 0 });
  const key = useRef<string | undefined>(undefined);
  const sending = useRef(false);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });
  const following = run !== undefined && !isRunOver(run);

  useEffect(() => {
    if (!run || isRunOver(run) || lost) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const { data } = await getTrainingRun(api, run.id, controller.signal);
        setTraining((current) => ({ ...current, run: data, attempt: current.attempt + 1 }));
        if (isRunOver(data)) done.current();
      } catch (error) {
        if (!controller.signal.aborted) setTraining((current) => ({ ...current, lost: analyticsFailure(error) }));
      }
    }, runPollDelayMs(attempt));
    // Leaving the screen stops the wait and the read that is out.
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [api, run, attempt, lost]);

  const send = async () => {
    setAsking(false);
    if (sending.current) return;
    sending.current = true;
    // One key per intent: it is kept until the service takes the training.
    key.current ??= idempotencyKey();
    try {
      const { data } = await trainModels(api, dataset, key.current);
      key.current = undefined;
      setTraining({ run: data, attempt: 0 });
    } catch (error) {
      setTraining({ attempt: 0, refused: analyticsFailure(error, { write: true }) });
    } finally {
      sending.current = false;
    }
  };

  const no = refused && analyticsFailureText(refused);
  const said = run && runText(run);
  const where = lost && analyticsFailureText(lost);
  return (
    <Card as="section" heading="Entrenamiento" headingLevel={2}>
      <p className="donor-note">El modelo se entrena solo cada semana. Aquí puedes pedir un entrenamiento ahora.</p>
      <div className="donor-actions">
        <Button disabled={following} onClick={() => setAsking(true)}>
          Entrenar el modelo
        </Button>
      </div>
      {asking && (
        <Modal
          open
          onClose={() => setAsking(false)}
          title="Entrenar el modelo"
          closeLabel="Cerrar diálogo"
          footer={
            <>
              <Button variant="secondary" onClick={() => setAsking(false)}>
                Cancelar
              </Button>
              <Button onClick={() => void send()}>Entrenar</Button>
            </>
          }
        >
          <p>Se entrenará una versión nueva con los datos {dataset === 'DEMO' ? 'ficticios' : 'reales'}. Solo reemplazará a la vigente si su error es menor o si pronostica una serie que la vigente no puede.</p>
        </Modal>
      )}
      {no && refused && (
        <Alert tone="danger" title={no.title}>
          {no.detail && <p>{no.detail}</p>}
          {refused.kind === 'session-expired' && <Button onClick={() => void login(path)}>Ingresar de nuevo</Button>}
        </Alert>
      )}
      {said && !lost && (
        <Alert tone={said.tone} title={said.title}>
          {said.detail && <p>{said.detail}</p>}
        </Alert>
      )}
      {where && lost && (
        <ErrorState
          title="No pudimos consultar el entrenamiento"
          detail={where.detail ? `${where.title.replace(/\.$/, '')}. ${where.detail}` : where.title}
          onRetry={canRepeat(lost) ? () => setTraining((current) => ({ ...current, lost: undefined })) : undefined}
        />
      )}
    </Card>
  );
}
