import { exportMyData } from '@yawar/shared';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useApi } from '../api/context';
import { useAuth } from '../auth/context';
import { exportErrorMessage, isTransient, needsNewSignIn, statusOf } from './donorMessages';
import { saveFile } from './saveFile';

const STARTED_MESSAGE = 'La descarga comenzó.';

export function DonorExport() {
  const api = useApi();
  const { login } = useAuth();
  const heading = useRef<HTMLHeadingElement>(null);
  const [downloading, setDownloading] = useState(false);
  const [started, setStarted] = useState(false);
  const [failedStatus, setFailedStatus] = useState<number | null>(null);

  useEffect(() => {
    heading.current?.focus();
  }, []);

  /** Runs only on click. The file is saved and dropped: it is never cached or kept in state. */
  async function download() {
    if (downloading) return;
    setDownloading(true);
    setStarted(false);
    setFailedStatus(null);
    try {
      await saveFile(await exportMyData(api));
      setStarted(true);
    } catch (failure) {
      setFailedStatus(failure instanceof Error ? statusOf(failure) : 0);
    } finally {
      setDownloading(false);
    }
  }

  return (
    <>
      <h1 ref={heading} tabIndex={-1}>
        Descargar mis datos
      </h1>
      <p>
        <Link to="/donor/profile">Volver a mi perfil</Link>
      </p>
      <p>Puedes descargar una copia de los datos que Yawar guarda sobre ti. El archivo incluye:</p>
      <ul>
        <li>tu perfil;</li>
        <li>tus consentimientos, activos y retirados;</li>
        <li>el historial de cambios de tu perfil;</li>
        <li>tus solicitudes de corrección del tipo de sangre;</li>
        <li>el correo y el nombre de tu cuenta.</li>
      </ul>
      <p className="notice">
        Es un archivo personal con datos de salud. Guárdalo en un lugar seguro y no lo compartas.
        Yawar no conserva ninguna copia en tu navegador.
      </p>

      <div role="status">{started && <p>{STARTED_MESSAGE}</p>}</div>
      {failedStatus !== null && (
        <div role="alert">
          <p>{exportErrorMessage(failedStatus)}</p>
          {needsNewSignIn(failedStatus) && (
            <button type="button" onClick={() => void login('/donor/export')}>
              Ingresar de nuevo
            </button>
          )}
          {failedStatus === 404 && <Link to="/donor/profile">Abrir mi perfil</Link>}
          {isTransient(failedStatus) && (
            <button type="button" onClick={() => void download()}>
              Reintentar
            </button>
          )}
        </div>
      )}

      <p>
        <button
          type="button"
          disabled={downloading}
          aria-busy={downloading}
          onClick={() => void download()}
        >
          {downloading ? 'Preparando el archivo…' : 'Descargar mis datos'}
        </button>
      </p>
    </>
  );
}
