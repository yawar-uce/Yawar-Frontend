package ec.yawar.mobile;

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
                if (url == null || url.startsWith(bridge.getLocalUrl())) {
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
}
