package ec.yawar.mobile;

import android.net.Uri;
import android.webkit.WebHistoryItem;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;

/**
 * Android never asks the local server to answer a redirected request, so the redirect from Keycloak back to the app
 * (sign-in and sign-out) would go to the network and fail. Such a redirect is loaded again as a new navigation, and
 * the sign-in pages are then dropped from the history: going back to them would reload the app and lose the session.
 * It also keeps the sign-in pages of a Keycloak outside localhost (a deployed environment) in the app.
 */
class AppRedirectWebViewClient extends BridgeWebViewClient {

    private final Uri app;
    /** Origin of a Keycloak outside localhost, written by scripts/build.mjs; null for the local one. */
    private final Uri signIn;
    private boolean returning;

    AppRedirectWebViewClient(Bridge bridge) {
        super(bridge);
        app = Uri.parse(bridge.getLocalUrl());
        String origin = bridge.getConfig().getPluginConfiguration("SignIn").getString("origin");
        signIn = origin == null ? null : Uri.parse(origin);
    }

    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        Uri url = request.getUrl();
        if (isApp(url) && request.isForMainFrame() && request.isRedirect()) {
            returning = true;
            view.post(() -> view.loadUrl(url.toString()));
            return true;
        }
        // Capacitor would open another host in the browser. Its allowNavigation setting is not used: it makes the app
        // fetch those pages itself and add the native bridge to them.
        if (signIn != null && sameOrigin(signIn, url)) {
            return false;
        }
        return super.shouldOverrideUrlLoading(view, request);
    }

    @Override
    public void onPageFinished(WebView view, String url) {
        super.onPageFinished(view, url);
        // The replaced redirect also reports a finished page while the sign-in page is still the current one.
        WebHistoryItem current = view.copyBackForwardList().getCurrentItem();
        if (returning && current != null && isApp(Uri.parse(current.getUrl()))) {
            returning = false;
            view.clearHistory();
        }
    }

    private boolean isApp(Uri url) {
        return sameOrigin(app, url);
    }

    private static boolean sameOrigin(Uri origin, Uri url) {
        return origin.getScheme().equals(url.getScheme()) && origin.getAuthority().equals(url.getAuthority());
    }
}
