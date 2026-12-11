import { ecuadorDayKey } from '@yawar/shared';
import { shiftLocalDate } from '@yawar/shared/intakeDays';
import { useCallback, useEffect, useState } from 'react';

/** The longest wait a browser timer accepts (2^31 - 1 ms); a longer one fires at once. */
const MAX_TIMER_MS = 2_147_483_647;

/** A moment after midnight, so the clock of the device has certainly turned the page. */
const MIDNIGHT_MARGIN_MS = 1_000;

/** Ecuador (America/Guayaquil) has no daylight saving time: UTC-5 all year. */
const ECUADOR_OFFSET = '-05:00';

/** Milliseconds from `now` to the next midnight of Ecuador, the start of the next calendar day there. */
export function msUntilEcuadorMidnight(now: Date): number {
  const next = Date.parse(`${shiftLocalDate(ecuadorDayKey(now), 1)}T00:00:00${ECUADOR_OFFSET}`);
  return Math.max(next - now.getTime(), 0);
}

/**
 * "Now" as the device knows it, for a screen that counts days in Ecuador. Render stays pure: the moment is state, and it is read
 * again (`refresh`) when the staff member does something, when the page comes back to the foreground (a timer sleeps in a
 * hidden tab) and by one timer set for the next midnight of Ecuador, so a screen left open overnight turns the page without
 * a click. The timer is not a poll: it is one wait per day, cleared when the screen closes.
 */
export function useEcuadorClock(): { now: Date; refresh: () => Date } {
  const [now, setNow] = useState(() => new Date());

  const refresh = useCallback(() => {
    const fresh = new Date();
    setNow(fresh);
    return fresh;
  }, []);

  useEffect(() => {
    const wait = Math.min(msUntilEcuadorMidnight(new Date()) + MIDNIGHT_MARGIN_MS, MAX_TIMER_MS);
    const timer = setTimeout(refresh, wait);
    return () => clearTimeout(timer);
  }, [now, refresh]);

  useEffect(() => {
    const whenVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    document.addEventListener('visibilitychange', whenVisible);
    window.addEventListener('focus', refresh);
    return () => {
      document.removeEventListener('visibilitychange', whenVisible);
      window.removeEventListener('focus', refresh);
    };
  }, [refresh]);

  return { now, refresh };
}
