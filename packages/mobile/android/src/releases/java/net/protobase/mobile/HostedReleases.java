package net.protobase.mobile;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.PublicKey;
import java.security.interfaces.RSAPublicKey;
import java.security.spec.X509EncodedKeySpec;
import java.util.Base64;
import java.util.HashSet;
import java.util.Properties;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The live updater for a host's own native views, which serve the shell's files themselves rather than through
 * Capacitor's web view (GuardedLiveUpdate's target). They take Protobase's shell release from the release base that
 * serves it, `<base>/release.json` and the files beside it, downloaded as the app's own updater downloads them
 * (ReleaseDownload), through the same checks as every release: the statement, key, app and order checks
 * (BundleCheck). The shell release names no app, as one release serves every host app; one that names another app is
 * refused. The host serves `currentFiles()`, or its own shell while that is null, starts a `check`, which sets a new
 * release next and says so, and calls `swap` when it is ready to serve that release, such as before it opens a view. Nothing else changes which files it serves. Needs Android 8 (API 26), for java.util.Base64.
 *
 * Its releases, their downloads and its state are its own, in the folder it is given, so a host may keep several, one
 * per set of files it serves.
 */
public final class HostedReleases {

    /** Why the updater cannot run. */
    public static final class Refusal extends Exception {
        Refusal(String reason) {
            super(reason);
        }
    }

    private static final String STATE = "state.properties";
    private static final String CURRENT = "current";
    private static final String NEXT = "next";
    private static final String HIGHEST = "highest";
    private static final int MAX_SHELL_MANIFEST = 64 * 1024;

    // One check at a time; `lock` covers the state between a check's choice and a swap.
    private final ExecutorService checks = Executors.newSingleThreadExecutor();
    private final Object lock = new Object();

    private final PublicKey key;
    private final ReleaseBinary binary;
    private final long[] builtInOrder;
    private final String base;
    private final File bundles;
    private final File downloads;
    private final File stateFile;
    private final Properties state = new Properties();

    /**
     * The updater of the binary's own shell, whose `protobase.shell.json` is `shellManifest`, taking releases from the
     * release base `settings` names for app `appId`, keeping what it downloads in `storage`, a folder of its own; or why
     * it cannot. A debuggable build may take them over http from the device itself.
     */
    public static HostedReleases make(HostedReleaseSettings settings, byte[] shellManifest, File storage, String appId, boolean debuggable) throws Refusal {
        long[] builtInOrder = builtInOrder(shellManifest);
        if (builtInOrder == null) throw new Refusal("HostedReleases needs a built shell, whose protobase.shell.json names its build time");
        if (!ReleaseBase.isAllowed(settings.base, debuggable)) throw new Refusal("HostedReleases needs an https release base, or in a debuggable build http to the device itself");
        if (appId == null || appId.isEmpty()) throw new Refusal("HostedReleases needs the app's id");
        return new HostedReleases(rsaKey(settings.publicKey), new ReleaseBinary(appId), builtInOrder, settings.base, storage);
    }

    HostedReleases(PublicKey key, ReleaseBinary binary, long[] builtInOrder, String base, File storage) {
        this.key = key;
        this.binary = binary;
        this.builtInOrder = builtInOrder;
        this.base = base;
        bundles = new File(storage, "bundles");
        downloads = new File(storage, "downloads");
        stateFile = new File(storage, STATE);
        BundleRemoval.delete(storage, downloads);
        synchronized (lock) {
            load();
            start();
        }
    }

    /** The folder the host serves: the downloaded release it swapped in, or null for the binary's own shell. */
    public File currentFiles() {
        synchronized (lock) {
            return folder(state.getProperty(CURRENT));
        }
    }

    /** The folder of the release set next, which `swap` serves, or null when none is. */
    public File nextFiles() {
        synchronized (lock) {
            return folder(state.getProperty(NEXT));
        }
    }

    /**
     * Asks the release base for its release and, when it is a new one, downloads it, checks it and sets it next, in the
     * background; `done` gets what happened, on the updater's own thread, before the next check starts, so a release
     * reported ready is still there while `done` runs.
     */
    public void check(Consumer<HostedCheck> done) {
        checks.execute(() -> done.accept(run()));
    }

    /**
     * Makes the release set next the one the host serves, checked on disk once more, and deletes every other release.
     * False when none is set next, or it fails its check, which drops it.
     */
    public boolean swap() {
        synchronized (lock) {
            String next = state.getProperty(NEXT);
            if (next == null || next.equals(state.getProperty(CURRENT))) return false;
            state.remove(NEXT);
            try {
                BundleCheck.check(new File(bundles, next), next, key, binary);
                state.setProperty(CURRENT, next);
                return true;
            } catch (BundleRefused e) {
                return false;
            } finally {
                save();
                prune();
            }
        }
    }

    private HostedCheck run() {
        String current;
        String next;
        long[] highest;
        synchronized (lock) {
            current = state.getProperty(CURRENT);
            next = state.getProperty(NEXT);
            highest = ReleaseOrder.parse(state.getProperty(HIGHEST));
        }
        File dir = new File(downloads, UUID.randomUUID().toString());
        try {
            if (!dir.mkdirs() || !(bundles.isDirectory() || bundles.mkdirs())) throw new IOException("Cannot create " + dir);
            OwnFiles own = current == null ? OwnFiles.NONE : OwnFiles.inFolder(new File(bundles, current));
            // A release the host serves or has set next is no new one.
            ReleaseDownload.Wanted wanted = bundleId -> !bundleId.equals(current) && !bundleId.equals(next);
            ReleaseStatement downloaded = new ReleaseDownload(base, key, binary).download(dir, own, builtInOrder, highest, wanted);
            if (downloaded == null) return HostedCheck.UNCHANGED;
            String id = downloaded.id;
            synchronized (lock) {
                File target = new File(bundles, id);
                // The same release downloaded before stays; it is checked again below anyway.
                if (!target.exists() && !dir.renameTo(target)) throw new IOException("Cannot move " + dir);
                if (ReleaseOrder.compare(downloaded.order, ReleaseOrder.parse(state.getProperty(HIGHEST))) > 0) state.setProperty(HIGHEST, ReleaseOrder.format(downloaded.order));
                ReleaseStatement checked = BundleCheck.check(target, id, key, binary);
                ReleaseOrder.acceptNext(checked.order, currentOrder(), ReleaseOrder.parse(state.getProperty(HIGHEST)));
                state.setProperty(NEXT, id);
                save();
                prune();
                return HostedCheck.ready(target);
            }
        } catch (ReleaseDownload.NoAnswer e) {
            return HostedCheck.UNCHANGED;
        } catch (BundleRefused e) {
            synchronized (lock) {
                save();
                prune();
            }
            return HostedCheck.refused(e.getMessage());
        } catch (IOException e) {
            synchronized (lock) {
                prune();
            }
            return HostedCheck.FAILED;
        } finally {
            BundleRemoval.delete(downloads, dir);
        }
    }

    // At the start: the release swapped in earlier, and the one set next, each stay only while it passes its check, for
    // this binary and above its own shell, which an update of the app may have raised; otherwise the host serves the
    // binary's own shell again, and nothing is set next.
    private void start() {
        if (!holds(state.getProperty(CURRENT))) state.remove(CURRENT);
        if (!holds(state.getProperty(NEXT))) state.remove(NEXT);
        save();
        prune();
    }

    // Whether release `id` passes its check and is newer than the binary's own shell.
    private boolean holds(String id) {
        if (id == null) return false;
        try {
            return ReleaseOrder.compare(BundleCheck.check(new File(bundles, id), id, key, binary).order, builtInOrder) > 0;
        } catch (BundleRefused e) {
            return false;
        }
    }

    // The order of the release the host serves, or of its own shell.
    private long[] currentOrder() throws BundleRefused {
        String current = state.getProperty(CURRENT);
        return current == null ? builtInOrder : BundleCheck.check(new File(bundles, current), current, key, binary).order;
    }

    // Deletes every release folder but the current and next one.
    private void prune() {
        Set<String> kept = new HashSet<>();
        for (String name : new String[] { CURRENT, NEXT }) if (state.getProperty(name) != null) kept.add(state.getProperty(name));
        File[] children = bundles.listFiles();
        if (children == null) return;
        for (File child : children) if (!kept.contains(child.getName())) BundleRemoval.delete(bundles, child);
    }

    private File folder(String id) {
        return id == null ? null : new File(bundles, id);
    }

    // The state as saved, keeping only values of a bundle id's shape and an order.
    private void load() {
        try (InputStream in = new FileInputStream(stateFile)) {
            state.load(in);
        } catch (IOException e) {
            state.clear();
        }
        for (String name : new String[] { CURRENT, NEXT }) if (!BundlesFolder.isBundleIdShape(state.getProperty(name))) state.remove(name);
        if (ReleaseOrder.parseBuiltIn(state.getProperty(HIGHEST)) == null) state.remove(HIGHEST);
    }

    // Written whole beside the file, then moved over it, so a crash leaves the old state or the new one.
    private void save() {
        File written = new File(stateFile.getPath() + ".new");
        if (!stateFile.getParentFile().isDirectory() && !stateFile.getParentFile().mkdirs()) return;
        try (OutputStream out = new FileOutputStream(written)) {
            state.store(out, null);
        } catch (IOException e) {
            return;
        }
        if (!written.renameTo(stateFile)) written.delete();
    }

    // The order of a shell whose `protobase.shell.json` is `manifest`, `[builtAt, 0]` as a release of the same shell is
    // ordered (`releaseOrder` in @protobase/server), or null when it names no build time.
    static long[] builtInOrder(byte[] manifest) {
        if (manifest == null || manifest.length > MAX_SHELL_MANIFEST) return null;
        try {
            Object builtAt = new JSONObject(new String(manifest, StandardCharsets.UTF_8)).opt("builtAt");
            if (!(builtAt instanceof Integer || builtAt instanceof Long) || ((Number) builtAt).longValue() <= 0) return null;
            return new long[] { ((Number) builtAt).longValue(), 0 };
        } catch (JSONException e) {
            return null;
        }
    }

    // An RSA public key as base64 SPKI DER, with or without PEM's lines. The shell release is always signed, so a host
    // pins its key, unlike an app's own updater, which may take unsigned releases.
    private static PublicKey rsaKey(String value) throws Refusal {
        if (value == null) throw new Refusal("HostedReleases needs the public key of the shell release's signing key");
        String body = value.replace("-----BEGIN PUBLIC KEY-----", "").replace("-----END PUBLIC KEY-----", "").replaceAll("\\s", "");
        try {
            PublicKey key = KeyFactory.getInstance("RSA").generatePublic(new X509EncodedKeySpec(Base64.getDecoder().decode(body)));
            if (key instanceof RSAPublicKey) return key;
        } catch (GeneralSecurityException | IllegalArgumentException e) {
            // Refused below.
        }
        throw new Refusal("HostedReleases needs an RSA public key");
    }
}
