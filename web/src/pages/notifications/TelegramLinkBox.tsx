import { formatEcuadorDateTime, formatEcuadorHour } from '@yawar/shared';
import type { TelegramLink } from '@yawar/shared/notifications';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Button, buttonClassName } from '../../ui';

/** The drawing and its encoder are loaded only when a computer needs them. */
const Qr = lazy(() => import('./Qr'));

/** The clock, once a second: it reads nothing, it only notices that the link expired. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/**
 * The one-time link to the bot, with its code already in it: the donor only presses Start. A computer also shows it as a QR for
 * the phone. The link is in memory only and goes away with the screen.
 */
export function TelegramLinkBox({ link, busy, onRenew }: { link: TelegramLink; busy: boolean; onRenew: () => void }) {
  const expired = useNow() >= Date.parse(link.expiresAt);
  if (expired) {
    return (
      <>
        <p role="status">El enlace venció.</p>
        <Button loading={busy} onClick={onRenew}>
          Pedir otro enlace
        </Button>
      </>
    );
  }
  return (
    <>
      <p>Presiona Iniciar en Telegram y vuelve a esta página: aquí verás que quedó vinculado.</p>
      <p>
        <a className={buttonClassName({ variant: 'primary' })} href={link.url} target="_blank" rel="noopener noreferrer">
          Abrir Telegram
        </a>
      </p>
      {window.matchMedia?.('(pointer: fine)').matches && (
        <Suspense fallback={null}>
          <Qr text={link.url} label="Código QR para abrir Telegram en tu celular" />
        </Suspense>
      )}
      <p>
        El enlace vence a las <time dateTime={link.expiresAt}>{formatEcuadorHour(new Date(link.expiresAt))}</time>.
      </p>
    </>
  );
}

export const linkedText = (linkedAt: string | null | undefined): string => (linkedAt ? `Vinculado el ${formatEcuadorDateTime(linkedAt)}.` : 'Vinculado.');
