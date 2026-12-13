import { exportMyData } from '@yawar/shared';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useApi } from '../api/context';
import { useAuth } from '../auth/context';
import { Alert, Button, ButtonLink, Card } from '../ui';
import { type DonorFailure, donorFailureOf, exportErrorMessage, isTransient, needsNewSignIn } from './donorMessages';
import { saveFile } from './saveFile';
import './donor.css';

const STARTED_MESSAGE = 'La descarga comenzó.';

export function DonorExport() {
  const api = useApi();
  const { login } = useAuth();
  const heading = useRef<HTMLHeadingElement>(null);
  const inFlight = useRef(false);
  const [downloading, setDownloading] = useState(false);
  const [started, setStarted] = useState(false);
  const [failure, setFailure] = useState<DonorFailure | null>(null);
  const failedStatus = failure?.status ?? null;

  useEffect(() => {
    heading.current?.focus();
  }, []);

  /** Runs only on click. The file is saved and dropped: it is never cached or kept in state. */
  async function download() {
    // The ref guards the same tick; the button (aria-disabled, not disabled) keeps the focus while it loads.
    if (inFlight.current) return;
    inFlight.current = true;
    setDownloading(true);
    setStarted(false);
    setFailure(null);
    try {
      await saveFile(await exportMyData(api));
      setStarted(true);
    } catch (error) {
      setFailure(donorFailureOf(error));
    } finally {
      inFlight.current = false;
      setDownloading(false);
    }
  }

  return (
    <div className="donor-page">
      <h1 ref={heading} tabIndex={-1}>
        Descargar mis datos
      </h1>
      <p>
        <Link to="/donor/profile">Volver a mi perfil</Link>
      </p>

      <Card
        footer={
          <Button loading={downloading} onClick={() => void download()}>
            {downloading ? 'Preparando el archivo…' : 'Descargar mis datos'}
          </Button>
        }
      >
        <p>Puedes descargar una copia de los datos que Yawar guarda sobre ti. El archivo incluye:</p>
        <ul className="donor-list">
          <li>tu perfil;</li>
          <li>tus consentimientos, activos y retirados;</li>
          <li>el historial de cambios de tu perfil;</li>
          <li>tus solicitudes de corrección del tipo de sangre;</li>
          <li>el correo y el nombre de tu cuenta.</li>
        </ul>
        <Alert tone="warning" live={false}>
          <p>
            Es un archivo personal con datos de salud. Guárdalo en un lugar seguro y no lo compartas.
            Yawar no conserva ninguna copia en tu navegador.
          </p>
        </Alert>
      </Card>

      {/* The live region stays on the page; the message is put inside it, so it is announced. */}
      <div className="donor-live" role="status">
        {started && (
          <Alert tone="success" live={false}>
            <p>{STARTED_MESSAGE}</p>
          </Alert>
        )}
      </div>
      {failure !== null && failedStatus !== null && (
        <Alert tone="danger">
          <p>{exportErrorMessage(failure)}</p>
          {(needsNewSignIn(failedStatus) || failedStatus === 404 || isTransient(failedStatus)) && (
            <div className="donor-actions">
              {needsNewSignIn(failedStatus) && (
                <Button variant="secondary" onClick={() => void login('/donor/export')}>
                  Ingresar de nuevo
                </Button>
              )}
              {failedStatus === 404 && (
                <ButtonLink variant="secondary" to="/donor/profile">
                  Abrir mi perfil
                </ButtonLink>
              )}
              {isTransient(failedStatus) && (
                <Button variant="secondary" onClick={() => void download()}>
                  Reintentar
                </Button>
              )}
            </div>
          )}
        </Alert>
      )}
    </div>
  );
}
