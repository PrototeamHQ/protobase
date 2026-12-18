package net.protobase.mobile;

import android.app.Activity;
import android.content.pm.ApplicationInfo;
import android.content.SharedPreferences;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Logger;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginConfig;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import io.capawesome.capacitorjs.plugins.liveupdate.LiveUpdatePlugin;
import java.io.File;
import java.io.IOException;
import java.lang.reflect.Method;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.PublicKey;
import java.security.interfaces.RSAPublicKey;
import java.security.spec.X509EncodedKeySpec;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Takes the stock LiveUpdate plugin's (8.7.1) place, so page script cannot steer the live updater. The CLI lists this
 * class in capacitor.plugins.json instead of the stock one: listed beside it, two instances would each run their own
 * rollback timer (LiveUpdate.java:147-171). Capacitor reaches only the methods a class's own overrides annotate
 * (PluginHandle.java:145-157), so this subclass decides what page script reaches and keeps the stock lifecycle.
 *
 * - Every reachable method is declared here or by Capacitor's Plugin; load() refuses to load otherwise, so a plugin
 *   upgrade that adds a method leaves no LiveUpdate at all rather than an open one.
 * - The methods the shell needs that take no input clear what page script passed before the stock code reads it.
 * - downloadBundle takes no input: it takes the release the app's release base serves, `releaseBase`, its own origin
 *   over https or, in a debuggable build alone, loopback http (ReleaseBase). It fetches `<base>/release.json`, the
 *   release's statement, checked against the pinned `publicKey` and this binary, and resolves with `{ bundleId }`, the
 *   release's id, which the page passes to setNextBundle. A release it holds already, as the one it runs, it names
 *   without a download; any other it downloads itself (ReleaseDownload), every file checked against the statement, a
 *   few per run of the app, so a loop cannot drain the data plan. Each call fetches the statement, so the calls too
 *   are bounded per run, before any is queued.
 * - Both take a release only above the order of the binary's own files, `builtInOrder`, the build time the CLI writes,
 *   so a reinstalled app cannot be taken below its own files; and neither takes a bundle the stock code blocked after
 *   rolling it back (BlockedBundles), which it checks only in the refused sync().
 * - setNextBundle checks the bundle on disk (BundleCheck), then takes it only above the running bundle's order and not
 *   below the highest the app downloaded; a refused bundle that is neither running nor next is deleted, as the stock
 *   code deletes an unused one (LiveUpdate.java:803-810). It is the only way to a downloaded bundle: reset, sync, a
 *   next bundle of null (the built-in one) and the rest are refused, reload only runs the next bundle and a rollback
 *   goes to the built-in one inside the stock code (LiveUpdate.java:1411).
 * - Ids are a single safe component naming a direct child of the bundles folder: the stock code joins them to its path
 *   unchecked (LiveUpdate.java:665-667,1299-1302).
 * - Everything else is refused: deleting, resetting, the vendor's cloud, config, channel and ids.
 * - load() also refuses background updates, which sync with the vendor's cloud outside every method here
 *   (LiveUpdate.java:420-433), and needs `autoDeleteBundles`, a `readyTimeout` and `autoBlockRolledBackBundles`, so
 *   ready() drops every bundle but the current and next one, and a bundle that never gets ready rolls back and is not
 *   taken again: page script cannot pin an older one.
 *
 * The config comes from capacitor.config.json, which ships in the binary outside the web part, beyond page script and
 * a live update. This source set compiles only when the app has the plugin's Gradle project, which the CLI's swap and
 * the build's plugin-list check take from the same list (@capacitor/cli android/update.js:20-36).
 */
@CapacitorPlugin(name = "LiveUpdate")
public class GuardedLiveUpdate extends LiveUpdatePlugin {

    private static final int MAX_DOWNLOADS = 3;
    private static final AtomicInteger downloads = new AtomicInteger();
    // A check every 15 minutes for two days of use, besides those on coming back to the foreground.
    private static final int MAX_CHECKS = 200;
    private static final AtomicInteger checks = new AtomicInteger();
    // One download at a time, and one lock over the highest order downloaded and the choice of the next bundle.
    private static final ExecutorService downloader = Executors.newSingleThreadExecutor();
    private static final Object order = new Object();
    // Beside the bundles folder, on the same file system, so a checked download moves into it whole.
    private static final String DOWNLOADS = "_protobase_live_update_downloads";
    private static final String ORDER_PREFS = "ProtobaseLiveUpdate";
    private static final String HIGHEST_ORDER = "highestOrder";

    private String releaseBase;
    private PublicKey publicKey;
    private ReleaseBinary binary;
    private long builtInOrder;

    @Override
    public void load() {
        for (Method method : getClass().getMethods()) {
            if (!method.isAnnotationPresent(PluginMethod.class)) continue;
            Class<?> declaring = method.getDeclaringClass();
            if (declaring == GuardedLiveUpdate.class || declaring == Plugin.class) continue;
            refuseToLoad("LiveUpdate." + method.getName() + " has no guard in this Protobase app");
        }
        PluginConfig config = getConfig();
        if (!"none".equals(config.getString("autoUpdateStrategy", "none"))) {
            refuseToLoad("plugins.LiveUpdate.autoUpdateStrategy must be \"none\" in a Protobase app");
        }
        if (!config.getBoolean("autoDeleteBundles", false)) {
            refuseToLoad("plugins.LiveUpdate.autoDeleteBundles must be true in a Protobase app");
        }
        if (config.getInt("readyTimeout", 0) <= 0) {
            refuseToLoad("plugins.LiveUpdate.readyTimeout must be above 0 in a Protobase app");
        }
        if (!config.getBoolean("autoBlockRolledBackBundles", false)) {
            refuseToLoad("plugins.LiveUpdate.autoBlockRolledBackBundles must be true in a Protobase app");
        }
        builtInOrder = ReleaseOrder.parseBuiltIn(config.getString("builtInOrder"));
        if (builtInOrder < 0) {
            refuseToLoad("plugins.LiveUpdate needs the order of the binary's own files, builtInOrder, in a Protobase app: run protobase mobile again");
        }
        releaseBase = config.getString("releaseBase");
        boolean debuggable = (getContext().getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        if (!ReleaseBase.isAllowed(releaseBase, debuggable)) {
            refuseToLoad("plugins.LiveUpdate.releaseBase must be an https URL, or in a debuggable build http to the device itself, in a Protobase app");
        }
        publicKey = rsaKey(config.getString("publicKey"));
        String fingerprint = config.getString("fingerprint");
        if (fingerprint == null || !Hex.isHex(fingerprint, 16)) {
            refuseToLoad("plugins.LiveUpdate needs the binary's fingerprint in a Protobase app: run protobase mobile again");
        }
        binary = new ReleaseBinary(getContext().getPackageName(), fingerprint);
        // What a download the app did not finish left.
        File downloads = new File(getContext().getFilesDir(), DOWNLOADS);
        BundleRemoval.delete(downloads, downloads);
        super.load();
    }

    // The key the releases are signed with: an RSA public key as base64 SPKI DER, with or without PEM's lines, as the
    // stock code reads it (LiveUpdate.java:744-755).
    private static PublicKey rsaKey(String value) {
        if (value == null || value.trim().isEmpty()) refuseToLoad("plugins.LiveUpdate.publicKey must be set in a Protobase app");
        String body = value.replace("-----BEGIN PUBLIC KEY-----", "").replace("-----END PUBLIC KEY-----", "").replaceAll("\\s", "");
        try {
            PublicKey key = KeyFactory.getInstance("RSA").generatePublic(new X509EncodedKeySpec(Base64.decode(body, Base64.DEFAULT)));
            if (!(key instanceof RSAPublicKey)) refuseToLoad("plugins.LiveUpdate.publicKey must be an RSA public key in a Protobase app");
            return key;
        } catch (GeneralSecurityException | IllegalArgumentException e) {
            refuseToLoad("plugins.LiveUpdate.publicKey must be an RSA public key in a Protobase app");
            return null;
        }
    }

    // Capacitor then leaves the plugin unregistered, logging only that it failed to load (PluginHandle.java:98-109), so
    // the reason is logged here.
    private static void refuseToLoad(String reason) {
        Logger.error(reason);
        throw new IllegalStateException(reason);
    }

    // Guarded

    @Override
    @PluginMethod
    public void downloadBundle(PluginCall call) {
        clear(call);
        if (checks.incrementAndGet() > MAX_CHECKS) {
            call.reject("LiveUpdate.downloadBundle was called too often in this run of the app");
            return;
        }
        downloader.execute(() -> download(call));
    }

    // Answers the call once what the download left is deleted, so its caller never sees it.
    private void download(PluginCall call) {
        File parent = new File(getContext().getFilesDir(), DOWNLOADS);
        File dir = new File(parent, UUID.randomUUID().toString());
        String bundleId = null;
        String refusal = null;
        try {
            bundleId = take(dir);
        } catch (BundleRefused e) {
            refusal = "LiveUpdate.downloadBundle refused the release: " + e.getMessage();
        } catch (IOException e) {
            refusal = "LiveUpdate.downloadBundle could not download the release";
        } finally {
            BundleRemoval.delete(parent, dir);
        }
        if (refusal != null) {
            call.reject(refusal);
            return;
        }
        JSObject result = new JSObject();
        result.put("bundleId", bundleId);
        call.resolve(result);
    }

    // Takes the release the base serves and returns its id: one the app holds already, as the same release downloaded
    // before, as it is, since setNextBundle checks it anyway; any other downloaded into `dir`, then moved into the
    // bundles folder, raising the highest order.
    private String take(File dir) throws BundleRefused, IOException {
        ReleaseDownload release = new ReleaseDownload(releaseBase, publicKey, binary);
        ReleaseStatement statement = release.statement();
        if (blocked(statement.id)) throw new BundleRefused("it was rolled back");
        File bundles = BundlesFolder.of(getContext());
        File target = new File(bundles, statement.id);
        // A release the app holds already, whose highest order a download cut short may not have raised.
        if (target.exists()) {
            raiseHighest(statement.order);
            return statement.id;
        }
        synchronized (order) {
            ReleaseOrder.acceptDownload(statement.order, builtInOrder, highestOrder());
        }
        if (downloads.incrementAndGet() > MAX_DOWNLOADS) throw new BundleRefused("the app downloaded too many releases in this run");
        if (!dir.mkdirs() || !(bundles.isDirectory() || bundles.mkdirs())) throw new IOException("Cannot create " + dir);
        release.fill(dir, statement);
        if (!dir.renameTo(target)) throw new IOException("Cannot move " + dir);
        raiseHighest(statement.order);
        return statement.id;
    }

    // Raises the highest order the app downloaded to the signed `releaseOrder` when it is higher.
    private void raiseHighest(long releaseOrder) throws BundleRefused {
        synchronized (order) {
            if (releaseOrder > highestOrder()) prefs().edit().putString(HIGHEST_ORDER, Long.toString(releaseOrder)).commit();
        }
    }

    @Override
    @PluginMethod
    public void setNextBundle(PluginCall call) {
        // A null id, which the stock code takes for the built-in bundle, is refused too: it would take the app below
        // what it downloaded, and only the stock rollback goes there.
        Object bundleId = call.getData().opt("bundleId");
        if (!(bundleId instanceof String) || !BundlesFolder.isBundleId(BundlesFolder.of(getContext()), (String) bundleId)) {
            Refusal.rejectMethod(call, "LiveUpdate", "setNextBundle");
            return;
        }
        String id = (String) bundleId;
        File bundles = BundlesFolder.of(getContext());
        synchronized (order) {
            try {
                if (blocked(id)) throw new BundleRefused("it was rolled back");
                ReleaseStatement next = BundleCheck.check(new File(bundles, id), id, publicKey, binary);
                ReleaseOrder.acceptNext(next.order, currentOrder(bundles), highestOrder());
            } catch (BundleRefused e) {
                if (!id.equals(bundleIdOf(getBridge().getServerBasePath())) && !id.equals(bundleIdOf(nextPath()))) {
                    BundleRemoval.delete(bundles, new File(bundles, id));
                }
                call.reject("LiveUpdate.setNextBundle refused bundle " + id + ": " + e.getMessage());
                return;
            }
            clear(call).put("bundleId", id);
            super.setNextBundle(call);
        }
    }

    // The running bundle's order: the built-in one's, or what its statement says, checked against the key.
    private long currentOrder(File bundles) throws BundleRefused {
        String current = bundleIdOf(getBridge().getServerBasePath());
        if (current == null) return builtInOrder;
        try {
            byte[] statement = Bounded.read(new File(new File(bundles, current), ReleaseStatement.FILE), ReleaseStatement.MAX_BYTES, "the running bundle's statement");
            return ReleaseStatement.verify(statement, current, publicKey).order;
        } catch (IOException e) {
            throw new BundleRefused("the running bundle's statement could not be read");
        }
    }

    private long highestOrder() throws BundleRefused {
        return ReleaseOrder.parseHighest(prefs().getString(HIGHEST_ORDER, null));
    }

    private boolean blocked(String bundleId) {
        String list = getContext().getSharedPreferences(LiveUpdatePlugin.SHARED_PREFERENCES_NAME, Activity.MODE_PRIVATE).getString(BlockedBundles.KEY, null);
        return BlockedBundles.blocks(list, bundleId);
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(ORDER_PREFS, Activity.MODE_PRIVATE);
    }

    // Where the stock code keeps the next bundle, Capacitor's server path (LiveUpdate.java:1550, Bridge.java:295-302).
    private String nextPath() {
        return getContext().getSharedPreferences(com.getcapacitor.plugin.WebView.WEBVIEW_PREFS_NAME, Activity.MODE_PRIVATE).getString(com.getcapacitor.plugin.WebView.CAP_SERVER_PATH, null);
    }

    // The id of the downloaded bundle at `path`, as the stock code names it (LiveUpdate.java:1214-1262), or null for the
    // built-in one and any path outside the bundles folder.
    private String bundleIdOf(String path) {
        if (path == null || path.isEmpty()) return null;
        File bundles = BundlesFolder.of(getContext());
        String name = new File(path).getName();
        return BundlesFolder.isBundleId(bundles, name) && new File(bundles, name).getAbsolutePath().equals(new File(path).getAbsolutePath()) ? name : null;
    }

    // Allowed: no input

    @Override
    @PluginMethod
    public void ready(PluginCall call) {
        clear(call);
        super.ready(call);
    }

    @Override
    @PluginMethod
    public void reload(PluginCall call) {
        clear(call);
        super.reload(call);
    }

    @Override
    @PluginMethod
    public void getCurrentBundle(PluginCall call) {
        clear(call);
        super.getCurrentBundle(call);
    }

    @Override
    @PluginMethod
    public void getNextBundle(PluginCall call) {
        clear(call);
        super.getNextBundle(call);
    }

    @Override
    @PluginMethod
    public void getDownloadedBundles(PluginCall call) {
        clear(call);
        super.getDownloadedBundles(call);
    }

    @Override
    @PluginMethod
    public void getVersionCode(PluginCall call) {
        clear(call);
        super.getVersionCode(call);
    }

    @Override
    @PluginMethod
    public void getVersionName(PluginCall call) {
        clear(call);
        super.getVersionName(call);
    }

    // Refused

    @Override
    @PluginMethod
    public void clearBlockedBundles(PluginCall call) {
        Refusal.rejectMethod(call, "LiveUpdate", "clearBlockedBundles");
    }

    @Override
    @PluginMethod
    public void deleteBundle(PluginCall call) {
        Refusal.rejectMethod(call, "LiveUpdate", "deleteBundle");
    }

    @Override
    @PluginMethod
    public void fetchChannels(PluginCall call) {
        Refusal.rejectMethod(call, "LiveUpdate", "fetchChannels");
    }

    @Override
    @PluginMethod
    public void fetchLatestBundle(PluginCall call) {
        Refusal.rejectMethod(call, "LiveUpdate", "fetchLatestBundle");
    }

    @Override
    @PluginMethod
    public void getBlockedBundles(PluginCall call) {
        Refusal.rejectMethod(call, "LiveUpdate", "getBlockedBundles");
    }

    @Override
    @PluginMethod
    public void getBundles(PluginCall call) {
        Refusal.rejectMethod(call, "LiveUpdate", "getBundles");
    }

    @Override
    @PluginMethod
    public void getChannel(PluginCall call) {
        Refusal.rejectMethod(call, "LiveUpdate", "getChannel");
    }

    @Override
    @PluginMethod
    public void getConfig(PluginCall call) {
        Refusal.rejectMethod(call, "LiveUpdate", "getConfig");
    }

    @Override
    @PluginMethod
    public void getCustomId(PluginCall call) {
        Refusal.rejectMethod(call, "LiveUpdate", "getCustomId");
    }

    @Override
    @PluginMethod
    public void getDeviceId(PluginCall call) {
        Refusal.rejectMethod(call, "LiveUpdate", "getDeviceId");
    }

    @Override
    @PluginMethod
    public void isSyncing(PluginCall call) {
        Refusal.rejectMethod(call, "LiveUpdate", "isSyncing");
    }

    @Override
    @PluginMethod
    public void reset(PluginCall call) {
        Refusal.rejectMethod(call, "LiveUpdate", "reset");
    }

    @Override
    @PluginMethod
    public void resetConfig(PluginCall call) {
        Refusal.rejectMethod(call, "LiveUpdate", "resetConfig");
    }

    @Override
    @PluginMethod
    public void setChannel(PluginCall call) {
        Refusal.rejectMethod(call, "LiveUpdate", "setChannel");
    }

    @Override
    @PluginMethod
    public void setConfig(PluginCall call) {
        Refusal.rejectMethod(call, "LiveUpdate", "setConfig");
    }

    @Override
    @PluginMethod
    public void setCustomId(PluginCall call) {
        Refusal.rejectMethod(call, "LiveUpdate", "setCustomId");
    }

    @Override
    @PluginMethod
    public void sync(PluginCall call) {
        Refusal.rejectMethod(call, "LiveUpdate", "sync");
    }

    // The live data the stock code reads (PluginCall.java:150-152), emptied: keys collected first, then removed.
    private static JSObject clear(PluginCall call) {
        JSObject data = call.getData();
        List<String> keys = new ArrayList<>();
        for (Iterator<String> it = data.keys(); it.hasNext(); ) keys.add(it.next());
        for (String key : keys) data.remove(key);
        return data;
    }
}
