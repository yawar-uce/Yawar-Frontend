import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useLocation } from 'react-router';
import { Alert, Button } from '../ui';
import { useAuth } from './context';
import { CALLBACK_PATH } from './initTimeout';

const MESSAGE = 'No pudimos conectar con el servicio de acceso.';

/**
 * While the notice is shown the page keeps room for it: `html.has-auth-notice` adds `--auth-notice-inset` (the height of
 * the notice and the gap under it) as padding at the bottom of the body and as `scroll-padding-bottom`. The notice is fixed
 * to the viewport, so it never moves anything; the padding only makes sure the last lines of the page (and a focused control
 * that scrolls into view) can be brought above it on a phone, where it is over 120 px tall.
 */
function useReservedRoom(notice: RefObject<HTMLElement | null>, shown: boolean) {
  // A layout effect: the room is reserved before the browser paints the notice, so the page never jumps and the class is there
  // as soon as the notice is in the DOM.
  useLayoutEffect(() => {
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
 * Tells the visitor that the identity service did not answer, without blocking the page. The visible notice is fixed to
 * the viewport, has no live role, and closes with the button or with Escape while the focus is inside it. It is announced
 * by a visually hidden polite `status` region that is always mounted and receives the text when the notice appears: a live
 * region that is inserted together with its content is often not announced. Not shown on /callback, whose page explains
 * the failure itself.
 */
export function AuthNotice() {
  const { state } = useAuth();
  const { pathname } = useLocation();
  const [dismissed, setDismissed] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const shown = state.status === 'anonymous' && Boolean(state.unavailable) && !dismissed && pathname !== CALLBACK_PATH;
  useReservedRoom(container, shown);

  // Escape is heard on the document while the notice is visible, so the container needs no key handler of its own. It
  // still closes only while the focus is inside the notice. A layout effect: the document listens from the commit that
  // shows the notice, not from a later task, so a key pressed as soon as it is on the page is heard.
  useLayoutEffect(() => {
    if (!shown) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      const inside = event.target instanceof Node && container.current?.contains(event.target);
      if (event.key === 'Escape' && inside) setDismissed(true);
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [shown]);

  return (
    <>
      <div className="visually-hidden auth-notice-live" role="status" data-testid="auth-notice-live">
        {shown ? MESSAGE : ''}
      </div>
      {shown && (
        <div ref={container} className="auth-notice">
          <Alert live={false} tone="warning" title={MESSAGE} onDismiss={() => setDismissed(true)}>
            <Button variant="secondary" onClick={() => window.location.reload()}>
              Reintentar
            </Button>
          </Alert>
        </div>
      )}
    </>
  );
}
