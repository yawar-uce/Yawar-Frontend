import { onTestFinished, vi } from 'vitest';

/**
 * A machine too busy to finish a render in the time React works before it gives the thread back (5 ms): every reading of
 * the clock is 10 ms after the one before. React then commits the render in one task and runs the passive effects
 * (`useEffect`) in a later one, so for a moment the new elements are on the page and those effects have not run. On a
 * free machine both happen in the same task and the moment cannot be seen; a loaded runner of CI shows it now and then.
 */
export function onASlowMachine() {
  const real = performance.now.bind(performance);
  let ahead = 0;
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => real() + (ahead += 10));
  onTestFinished(() => clock.mockRestore());
}

/**
 * Runs `then` in the same turn in which `find` first finds its element, before any later task, and resolves with what it
 * returns: what a user who acts at once (or a screen reader) meets.
 */
export function atFirstSight<T>(find: () => HTMLElement | null, then: (element: HTMLElement) => T): Promise<T> {
  return new Promise((resolve) => {
    const observer = new MutationObserver(() => {
      const element = find();
      if (!element) return;
      observer.disconnect();
      resolve(then(element));
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });
}
