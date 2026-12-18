package net.protobase.mobile;

import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Puts GuardedWebViewClient in front of the app's local server, with the API origin it adds to the SPA page,
 * `plugins.ProtobaseAuth.apiOrigin` from capacitor.config.json. It has no methods: it only acts when it loads, which
 * is before the first page, since Capacitor 8.5.3 loads plugins before it installs the bridge's WebViewClient on the
 * WebView (Bridge.java:231-233,281).
 */
@CapacitorPlugin(name = "ProtobaseLocalServerGuard")
public class LocalServerGuard extends Plugin {

    @Override
    public void load() {
        String apiOrigin = getBridge().getConfig().getPluginConfiguration("ProtobaseAuth").getString("apiOrigin");
        getBridge().setWebViewClient(new GuardedWebViewClient(getBridge(), BundlesFolder.of(getContext()), apiOrigin));
    }
}
