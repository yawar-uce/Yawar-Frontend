import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { useLocation } from 'react-router';
import { Alert, Button } from '../ui';
import { useAuth } from './context';
import { CALLBACK_PATH } from './initTimeout';

/**
 * While the notice is shown the page keeps room for it: `html.has-auth-notice` adds `--auth-notice-inset` (the height of
 * the notice and the gap under it) as padding at the bottom of the body and as `scroll-padding-bottom`. The notice is fixed
 * to the viewport, so it never moves anything; the padding only makes sure the last lines of the page (and a focused control
 * that scrolls into view) can be brought above it on a phone, where it is over 120 px tall.
 */
function useReservedRoom(notice: RefObject<HTMLElement | null>, shown: boolean) {
  useEffect(() => {
    const element = notice.current;
    if (!shown || !element) return;
    const root = document.documentElement;
    const measure = () => root.style.setProperty('--auth-notice-inset', `${Math.ceil(window.innerHeight - element.getBoundingClientRect().top)}px`);
    root.classList.add('has-auth-notice');
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
    observer?.observe(element);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      root.classList.remove('has-auth-notice');
      root.style.removeProperty('--auth-notice-inset');
    };
  }, [notice, shown]);
}

/**
 * Tells the visitor that the identity service did not answer, without blocking the page. It is a polite live region
 * (`role="status"`: the failure is not urgent, the page works without it), fixed to the viewport, and closes with the
 * button or with Escape while the focus is inside it. Not shown on /callback, whose page explains the failure itself.
 * It is not in the page until it is needed: an empty `status` would be a second one next to the loading state.
 */
export function AuthNotice() {
  const { state } = useAuth();
  const { pathname } = useLocation();
  const [dismissed, setDismissed] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const shown = state.status === 'anonymous' && Boolean(state.unavailable) && !dismissed && pathname !== CALLBACK_PATH;
  useReservedRoom(container, shown);

  const closeOnEscape = (event: KeyboardEvent) => {
    if (event.key === 'Escape') setDismissed(true);
  };

  if (!shown) return null;
  return (
    <div ref={container} className="auth-notice" role="status" onKeyDown={closeOnEscape}>
      <Alert live={false} tone="warning" title="No pudimos conectar con el servicio de acceso." onDismiss={() => setDismissed(true)}>
        <Button variant="secondary" onClick={() => window.location.reload()}>
          Reintentar
        </Button>
      </Alert>
    </div>
  );
}
