package ec.yawar.mobile;

import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {

    /** The splash screen never stays longer than this, whatever the page does. */
    private static final long SPLASH_LIMIT_MS = 3000;

    private boolean painted;
    private NetworkAvailability networkAvailability;

    @Override
    public void onDestroy() {
        if (networkAvailability != null) {
            networkAvailability.stop();
        }
        super.onDestroy();
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Before super.onCreate: it switches the window from the launch theme (the splash screen) to the app theme.
        SplashScreen splash = SplashScreen.installSplashScreen(this);
        // The splash screen stays until the WebView has something to show, so the donor never sees it empty.
        splash.setKeepOnScreenCondition(() -> !painted);
        registerPlugin(AppThemePlugin.class);
        super.onCreate(savedInstanceState);

        bridge.setWebViewClient(new AppRedirectWebViewClient(bridge));
        bridge.addWebViewListener(new WebViewListener() {
            @Override
            public void onPageCommitVisible(WebView view, String url) {
                painted = true;
            }
        });
        new Handler(Looper.getMainLooper()).postDelayed(() -> painted = true, SPLASH_LIMIT_MS);

        // The WebView does not know when the phone loses its network unless told (see NetworkAvailability).
        networkAvailability = new NetworkAvailability(this, bridge.getWebView());
        networkAvailability.start();

        // The bars take the theme the donor chose in the app (kept from the last run). Posted: Capacitor paints them in the
        // theme of the phone while it starts, and this has to come after.
        getWindow().getDecorView().post(() -> AppThemePlugin.applyStored(this));

        // Back. On the pages of the app the decision is the page's (mobile/shell/backButton.js, through the App plugin of
        // Capacitor: it knows about dialogs and starting points). This callback was added after the plugin's, so it comes
        // first, and passes the press on to it for those pages. The sign-in pages of a Keycloak outside localhost are not
        // the app's: no script of the app runs there, so back goes to the previous page or sends the app to the background.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = bridge.getWebView();
                String url = webView.getUrl();
                if (url == null || isAppOrigin(url, bridge.getLocalUrl())) {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                    setEnabled(true);
                } else if (webView.canGoBack()) {
                    webView.goBack();
                } else {
                    moveTaskToBack(true);
                }
            }
        });
    }

    /**
     * Whether {@code url} is on the origin of the app: the same scheme and authority (host and port) as the local URL. Not a
     * prefix test: "http://localhost.example.org/" starts with "http://localhost", and is not the app.
     */
    static boolean isAppOrigin(String url, String localUrl) {
        if (url == null || localUrl == null) {
            return false;
        }
        Uri page = Uri.parse(url);
        Uri app = Uri.parse(localUrl);
        return page.getScheme() != null
            && page.getAuthority() != null
            && page.getScheme().equalsIgnoreCase(app.getScheme())
            && page.getAuthority().equalsIgnoreCase(app.getAuthority());
    }
}
