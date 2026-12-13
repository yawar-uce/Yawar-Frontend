/* global document, location, window */
// The page of the offline screen: shows the state of offlineState.js and navigates to /_shell/retry, where the loopback server
// sends the window back to the page that failed. The page holds no address and talks to nothing else.
import { createOfflineState } from './offlineState.js';

const kind = new URLSearchParams(location.search).get('kind');
const state = createOfflineState({ hint: kind, online: navigator.onLine });

const title = document.getElementById('title');
const detail = document.getElementById('detail');
const status = document.getElementById('status');
const retry = document.getElementById('retry');

function show(view, { moveFocus = false } = {}) {
  title.textContent = view.title;
  detail.textContent = view.detail;
  status.textContent = view.status;
  document.title = `Yawar · ${view.title}`;
  if (view.retry) location.assign('/_shell/retry');
  if (moveFocus) title.focus();
}

retry.addEventListener('click', () => show(state.retryRequested()));
window.addEventListener('online', () => show(state.networkBack()));
window.addEventListener('offline', () => show(state.networkLost()));
// The title takes the focus on arrival (the screen reader reads the problem), and the button is the next stop of Tab.
show(state.start(), { moveFocus: true });
