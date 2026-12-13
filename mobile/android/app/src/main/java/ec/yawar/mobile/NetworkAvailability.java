package ec.yawar.mobile;

import android.app.Activity;
import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.webkit.WebView;

/**
 * Tells the WebView whether the phone has a network. An Android WebView does not follow the connectivity of the phone by
 * itself: {@code navigator.onLine} stays true, and the {@code online} and {@code offline} events never fire, unless the app
 * calls {@link WebView#setNetworkAvailable(boolean)}. The offline screen of the shell (mobile/shell/offlineOverlay.js) lives
 * on those two events, so this keeps them true to the phone: airplane mode, no signal, wifi without a route.
 *
 * It follows the default network only (the one the app's traffic uses) and needs ACCESS_NETWORK_STATE. Nothing is read from
 * the network and nothing is stored.
 */
final class NetworkAvailability extends ConnectivityManager.NetworkCallback {

    private final Activity activity;
    private final WebView webView;
    private final ConnectivityManager manager;
    private boolean started;

    NetworkAvailability(Activity activity, WebView webView) {
        this.activity = activity;
        this.webView = webView;
        this.manager = (ConnectivityManager) activity.getSystemService(Context.CONNECTIVITY_SERVICE);
    }

    /** Says what the phone has now, and from then on every change of the default network. */
    void start() {
        if (started || manager == null) {
            return;
        }
        started = true;
        publish(null);
        manager.registerDefaultNetworkCallback(this);
    }

    void stop() {
        if (!started) {
            return;
        }
        started = false;
        manager.unregisterNetworkCallback(this);
    }

    @Override
    public void onAvailable(Network network) {
        publish(null);
    }

    @Override
    public void onCapabilitiesChanged(Network network, NetworkCapabilities capabilities) {
        publish(null);
    }

    @Override
    public void onLost(Network network) {
        publish(network);
    }

    /** {@code lost} is the network that just went away: it does not count even if the system still lists it as active. */
    private void publish(Network lost) {
        boolean online = hasInternet(lost);
        // The callbacks come on a thread of the system; the WebView belongs to the UI thread.
        activity.runOnUiThread(() -> webView.setNetworkAvailable(online));
    }

    private boolean hasInternet(Network lost) {
        Network active = manager.getActiveNetwork();
        if (active == null || active.equals(lost)) {
            return false;
        }
        NetworkCapabilities capabilities = manager.getNetworkCapabilities(active);
        return capabilities != null && capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
    }
}
