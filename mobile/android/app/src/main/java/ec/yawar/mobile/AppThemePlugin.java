package ec.yawar.mobile;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.os.Build;
import android.view.Window;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The system bars in the theme of the app. The donor can choose light, dark or the theme of the phone in the web app, and
 * the choice can differ from the phone's. The web app does not know the bars; the shell (mobile/shell/shell.js) tells this
 * plugin the choice, and the plugin paints the strips under the status bar and the navigation bar with the colour of the page
 * (--bg of the web app, as the colour resource yawar_bg of that theme) and sets the icons dark on light or light on dark.
 *
 * The choice is kept, so the next start paints the bars before the page has run. Nothing else is stored.
 */
@CapacitorPlugin(name = "AppTheme")
public class AppThemePlugin extends Plugin {

    private static final String PREFERENCES = "yawar.theme";
    private static final String KEY = "preference";
    static final String LIGHT = "light";
    static final String DARK = "dark";
    static final String SYSTEM = "system";

    @PluginMethod
    public void set(PluginCall call) {
        String preference = normalize(call.getString("preference"));
        getContext().getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE).edit().putString(KEY, preference).apply();
        getBridge().executeOnMainThread(() -> {
            apply(getActivity(), preference);
            call.resolve();
        });
    }

    @Override
    protected void handleOnConfigurationChanged(Configuration newConfig) {
        super.handleOnConfigurationChanged(newConfig);
        // Capacitor's own SystemBars plugin sets the icons by the theme of the phone on every change of configuration (the
        // phone went dark, the screen turned). Once it has done that, the choice of the donor goes back on top.
        getBridge().executeOnMainThread(() -> applyStored(getActivity()));
    }

    /** light, dark or system; system for anything else. */
    static String normalize(String preference) {
        return LIGHT.equals(preference) || DARK.equals(preference) ? preference : SYSTEM;
    }

    /** Paints the bars with the choice kept from the last run (system when there is none). */
    static void applyStored(Activity activity) {
        SharedPreferences preferences = activity.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE);
        apply(activity, normalize(preferences.getString(KEY, SYSTEM)));
    }

    static void apply(Activity activity, String preference) {
        Configuration current = activity.getResources().getConfiguration();
        boolean systemIsDark = (current.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        boolean dark = DARK.equals(preference) || (SYSTEM.equals(preference) && systemIsDark);

        // The colour of the page in the chosen theme, read as if the phone were in that theme.
        Configuration themed = new Configuration(current);
        themed.uiMode = (themed.uiMode & ~Configuration.UI_MODE_NIGHT_MASK) | (dark ? Configuration.UI_MODE_NIGHT_YES : Configuration.UI_MODE_NIGHT_NO);
        int background = activity.createConfigurationContext(themed).getColor(R.color.yawar_bg);

        Window window = activity.getWindow();
        // The strips the system bars cover are the window behind the WebView: Capacitor pads the window by the size of the bars.
        window.getDecorView().setBackgroundColor(background);
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
            // Before Android 15 the bars have their own colour; from Android 15 they are transparent and these are ignored.
            window.setStatusBarColor(background);
            window.setNavigationBarColor(background);
        }
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
        controller.setAppearanceLightStatusBars(!dark);
        controller.setAppearanceLightNavigationBars(!dark);
    }
}
