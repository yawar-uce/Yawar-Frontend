import { ecuadorDayKey } from '@yawar/shared';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { msUntilEcuadorMidnight, useEcuadorClock } from './useEcuadorClock';

// 23:59:00 in Ecuador on Monday 14 December 2026 (04:59 UTC on the 15th): one minute to midnight.
const BEFORE_MIDNIGHT = '2026-12-15T04:59:00Z';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(BEFORE_MIDNIGHT));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('msUntilEcuadorMidnight', () => {
  it('counts to the next midnight of Ecuador, not of UTC and not of the device', () => {
    expect(msUntilEcuadorMidnight(new Date(BEFORE_MIDNIGHT))).toBe(60_000);
    // Noon in Ecuador is 17:00 UTC: twelve hours to go.
    expect(msUntilEcuadorMidnight(new Date('2026-12-14T17:00:00Z'))).toBe(12 * 3_600_000);
    // Midnight itself starts a whole new day.
    expect(msUntilEcuadorMidnight(new Date('2026-12-15T05:00:00Z'))).toBe(24 * 3_600_000);
  });

  it('is right across the end of a month and of a year', () => {
    expect(msUntilEcuadorMidnight(new Date('2027-01-01T04:30:00Z'))).toBe(30 * 60_000);
    expect(ecuadorDayKey(new Date(new Date('2027-01-01T04:30:00Z').getTime() + 30 * 60_000))).toBe('2027-01-01');
  });
});

describe('useEcuadorClock', () => {
  it('starts at the moment of the device', () => {
    const { result } = renderHook(() => useEcuadorClock());

    expect(result.current.now.toISOString()).toBe(BEFORE_MIDNIGHT.replace('Z', '.000Z'));
    expect(ecuadorDayKey(result.current.now)).toBe('2026-12-14');
  });

  it('turns the page at the midnight of Ecuador with no interaction at all', () => {
    const { result } = renderHook(() => useEcuadorClock());

    act(() => {
      vi.advanceTimersByTime(59_000);
    });
    expect(ecuadorDayKey(result.current.now)).toBe('2026-12-14');

    act(() => {
      vi.advanceTimersByTime(2_000);
    });
    expect(ecuadorDayKey(result.current.now)).toBe('2026-12-15');
  });

  it('sets the next wait again after each midnight: one a day, never a poll', () => {
    const { result } = renderHook(() => useEcuadorClock());

    act(() => {
      vi.advanceTimersByTime(61_000);
    });
    expect(vi.getTimerCount()).toBe(1);
    act(() => {
      vi.advanceTimersByTime(24 * 3_600_000);
    });
    expect(ecuadorDayKey(result.current.now)).toBe('2026-12-16');
  });

  it('reads the clock again when the page comes back to the foreground', () => {
    const { result } = renderHook(() => useEcuadorClock());
    // The tab slept: the system clock moved on although no timer ran.
    vi.setSystemTime(new Date('2026-12-15T06:00:00Z'));

    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect(ecuadorDayKey(result.current.now)).toBe('2026-12-15');
  });

  it('does not read the clock when the page goes to the background', () => {
    const { result } = renderHook(() => useEcuadorClock());
    const before = result.current.now;
    vi.setSystemTime(new Date('2026-12-15T06:00:00Z'));
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');

    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect(result.current.now).toBe(before);
    hidden.mockRestore();
  });

  it('reads the clock again when the window gets the focus', () => {
    const { result } = renderHook(() => useEcuadorClock());
    vi.setSystemTime(new Date('2026-12-15T06:00:00Z'));

    act(() => {
      window.dispatchEvent(new Event('focus'));
    });

    expect(ecuadorDayKey(result.current.now)).toBe('2026-12-15');
  });

  it('refresh returns the new moment and stores it', () => {
    const { result } = renderHook(() => useEcuadorClock());
    vi.setSystemTime(new Date('2026-12-15T06:00:00Z'));

    let fresh = new Date(0);
    act(() => {
      fresh = result.current.refresh();
    });

    expect(fresh.toISOString()).toBe('2026-12-15T06:00:00.000Z');
    expect(result.current.now).toBe(fresh);
  });

  it('clears its timer and listeners when the screen closes', () => {
    const removed = vi.spyOn(window, 'removeEventListener');
    const { unmount } = renderHook(() => useEcuadorClock());

    unmount();

    expect(vi.getTimerCount()).toBe(0);
    expect(removed).toHaveBeenCalledWith('focus', expect.any(Function));
    removed.mockRestore();
  });
});
