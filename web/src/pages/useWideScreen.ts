import { useSyncExternalStore } from 'react';

/** From this width a staff list is a table; below it each line is a card (a table of five columns does not fit a phone). */
export const WIDE_QUERY = '(min-width: 60rem)';

function subscribeWide(onChange: () => void) {
  if (typeof window.matchMedia !== 'function') return () => {};
  const query = window.matchMedia(WIDE_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

/** True on a wide screen. Where matchMedia does not exist (the tests of the logic) it is true: the table. */
export function useWideScreen(): boolean {
  return useSyncExternalStore(
    subscribeWide,
    () => (typeof window.matchMedia === 'function' ? window.matchMedia(WIDE_QUERY).matches : true),
    () => true,
  );
}
