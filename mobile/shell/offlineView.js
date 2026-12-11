// The markup of the offline screen and how a state of offlineState.js is shown in it (YAW-251). The overlay of the shell
// builds it, and error.html has the same markup written out so that it reads without a script; offlineScreen.test.js checks
// that both have the parts this file looks for.

const MARK = `<svg class="offline__mark" viewBox="0 0 32 32" width="72" height="72" focusable="false" aria-hidden="true">
  <mask id="offline-pulse" maskUnits="userSpaceOnUse" x="0" y="0" width="32" height="32">
    <path fill="white" d="M16 2.5C16 2.5 5.5 13.6 5.5 20a10.5 10.5 0 0 0 21 0C26.5 13.6 16 2.5 16 2.5Z" />
    <polyline points="9.5,20.5 13,20.5 15,15.5 18,25 20,20.5 22.5,20.5" fill="none" stroke="black" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
  </mask>
  <path fill="currentColor" mask="url(#offline-pulse)" d="M16 2.5C16 2.5 5.5 13.6 5.5 20a10.5 10.5 0 0 0 21 0C26.5 13.6 16 2.5 16 2.5Z" />
</svg>`;

/** The inside of the overlay: the mark, the title, what happened, the status for a screen reader, and the button. */
export const OVERLAY_BOX = `<div class="offline__box">
  ${MARK}
  <h1 id="offline-title" class="offline__title" tabindex="-1"></h1>
  <p id="offline-detail" class="offline__detail"></p>
  <p class="offline__status" role="status" aria-live="polite"></p>
  <button type="button" class="offline__retry">Reintentar</button>
</div>`;

/** The parts of a screen (the overlay or error.html), found by class. */
export function partsOf(root) {
  return {
    title: root.querySelector('.offline__title'),
    detail: root.querySelector('.offline__detail'),
    status: root.querySelector('.offline__status'),
    retry: root.querySelector('.offline__retry'),
  };
}

/** Writes a view of offlineState.js into the screen; `moveFocus` puts the focus on the title so a screen reader reads it. */
export function showView(root, view, { moveFocus = false } = {}) {
  const { title, detail, status } = partsOf(root);
  title.textContent = view.title;
  detail.textContent = view.detail;
  status.textContent = view.status;
  if (moveFocus) title.focus();
}
