// The script of error.html, the page Capacitor loads when the WebView cannot load a page at all (YAW-251): the sign-in page of a
// Keycloak that does not answer, for example. It says why with the logic of the offline screen and tries the app again when
// the donor asks or when the network comes back. The page that failed is not known here (Capacitor loads this one instead), so
// trying again starts the app from its home page.
import { readPreference } from './appTheme.js';
import { createOfflineState, SERVICE } from './offlineState.js';
import { showView } from './offlineView.js';

const screen = document.querySelector('.offline');
const retry = screen.querySelector('.offline__retry');

// The donor's choice of theme is in the storage of the app's own origin, which is this page's.
const theme = readPreference(window.localStorage);
if (theme !== 'system') document.documentElement.setAttribute('data-theme', theme);

const state = createOfflineState({ hint: SERVICE, online: window.navigator.onLine });

function show(view, options) {
  showView(screen, view, options);
  document.title = `Yawar · ${view.title}`;
  if (view.retry) window.location.replace('/');
}

retry.addEventListener('click', (event) => {
  event.preventDefault();
  show(state.retryRequested());
});
window.addEventListener('online', () => show(state.networkBack()));
window.addEventListener('offline', () => show(state.networkLost()));
// The title takes the focus on arrival (the screen reader reads the problem); the button is the next stop of Tab.
show(state.start(), { moveFocus: true });
