package net.protobase.mobile;

import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Gives the page Protobase's push provider, protobase-push-provider.js, which the shell finds at
 * window.protobasePushProvider: Capacitor runs it before the page's own scripts, as it runs its own (Bridge.java
 * injectScriptBeforeLoad), which a plugin may ask for only while it loads.
 */
@CapacitorPlugin(name = "ProtobasePush")
public class ProtobasePush extends Plugin {

    @Override
    public void load() {
        getBridge().injectScriptBeforeLoad("protobase-push-provider.js");
    }
}
