package net.protobase.mobile;

import java.nio.charset.StandardCharsets;
import java.security.InvalidKeyException;
import java.security.NoSuchAlgorithmException;
import java.security.PublicKey;
import java.security.Signature;
import java.security.SignatureException;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * A release's statement, `<base>/release.json` (`releaseStatementFile` in @protobase/schema): `{ payload, signature }`,
 * signed with the app's key, or `{ payload }` alone for an app that signs none, whose updater pins no key. The payload
 * embeds the release's manifest and binds it to its order and, for an app's own release, to the app.
 * Protobase's shell release for host apps names no app, as one release serves every app. It is the only file that says
 * which release is current, and the release's id is the first 16 hex of the sha256 of its bytes. Only bytes the
 * signature covers are parsed for what they say.
 */
final class ReleaseStatement {

    static final String FILE = "release.json";
    static final int MAX_BYTES = 1024 * 1024;
    private static final byte[] CONTEXT = "protobase-mobile-release\n".getBytes(StandardCharsets.UTF_8);
    private static final Set<String> KEYS = new HashSet<>(Arrays.asList("manifest", "order"));
    private static final Set<String> APP_KEYS = new HashSet<>(Arrays.asList("manifest", "order", "appId"));
    private static final int MAX_ORDER = 8;

    /** The release's id, which names its bundle folder. */
    final String id;
    final ReleaseManifest manifest;
    final long[] order;
    /** The app an app's own release is for; null in a shell release, which runs in every app. */
    final String appId;

    private ReleaseStatement(String id, ReleaseManifest manifest, long[] order, String appId) {
        this.id = id;
        this.manifest = manifest;
        this.order = order;
        this.appId = appId;
    }

    /** The id of the release whose statement is `file`: the first 16 hex of the sha256 of its bytes. */
    static String idOf(byte[] file) {
        return Sha256.of(file).substring(0, 16);
    }

    /**
     * The statement `file` holds, when it is the one release `bundleId` names (idOf) and `key` signed what it says. With
     * no key (null), as in an app that signs no release, its payload is taken unsigned and any signature is ignored, as
     * there is nothing to check it against; every other check stays.
     */
    static ReleaseStatement verify(byte[] file, String bundleId, PublicKey key) throws BundleRefused {
        if (file.length > MAX_BYTES) throw new BundleRefused("its statement is too large");
        if (!idOf(file).equals(bundleId)) throw new BundleRefused("its id does not name its statement");
        byte[] payload;
        Object signature;
        try {
            JSONObject outer = new JSONObject(new String(file, StandardCharsets.UTF_8));
            payload = Hex.decode(outer.getString("payload"), "its statement's payload");
            signature = outer.opt("signature");
        } catch (JSONException e) {
            throw new BundleRefused("its statement is malformed");
        }
        if (key != null) {
            if (!(signature instanceof String)) throw new BundleRefused("its statement is not signed with the app's key");
            if (!signed(payload, Hex.decode((String) signature, "its statement's signature"), key)) throw new BundleRefused("its statement is not signed with the app's key");
        }
        try {
            return parse(bundleId, new JSONObject(new String(payload, StandardCharsets.UTF_8)));
        } catch (JSONException e) {
            throw new BundleRefused("its statement says nothing it can read");
        }
    }

    private static boolean signed(byte[] payload, byte[] signature, PublicKey key) {
        try {
            Signature verifier = Signature.getInstance("SHA256withRSA");
            verifier.initVerify(key);
            verifier.update(CONTEXT);
            verifier.update(payload);
            return verifier.verify(signature);
        } catch (SignatureException e) {
            // A signature of the wrong length or shape.
            return false;
        } catch (NoSuchAlgorithmException | InvalidKeyException e) {
            // Every runtime has SHA256withRSA, and load() takes only an RSA key.
            throw new IllegalStateException(e);
        }
    }

    private static ReleaseStatement parse(String id, JSONObject payload) throws JSONException, BundleRefused {
        Set<String> keys = new HashSet<>();
        for (Iterator<String> it = payload.keys(); it.hasNext(); ) keys.add(it.next());
        boolean named = keys.equals(APP_KEYS);
        if (!named && !keys.equals(KEYS)) throw new BundleRefused("its statement does not say exactly what binds it");
        Object manifest = payload.get("manifest");
        Object appId = named ? payload.get("appId") : null;
        if (!(manifest instanceof JSONArray)) throw new BundleRefused("its statement names no manifest");
        if (named && !(appId instanceof String && !((String) appId).isEmpty())) throw new BundleRefused("its statement names no app");
        long[] order = order(payload.getJSONArray("order"));
        return new ReleaseStatement(id, ReleaseManifest.of((JSONArray) manifest), order, (String) appId);
    }

    private static long[] order(JSONArray array) throws JSONException, BundleRefused {
        if (array.length() == 0 || array.length() > MAX_ORDER) throw new BundleRefused("its statement names no order");
        long[] order = new long[array.length()];
        for (int i = 0; i < order.length; i++) {
            Object part = array.get(i);
            if (!(part instanceof Integer || part instanceof Long) || ((Number) part).longValue() < 0) {
                throw new BundleRefused("its statement names no order");
            }
            order[i] = ((Number) part).longValue();
        }
        return order;
    }
}
