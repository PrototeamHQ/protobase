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
 * signed with the app's key. The payload holds the release's manifest and binds it to its order, the app and the
 * binary's native fingerprint. The release's id, which names its bundle folder, is the first 16 hex of the sha256 of
 * the statement's bytes. Only bytes the signature covers are parsed for what they say.
 */
final class ReleaseStatement {

    static final String FILE = "release.json";
    static final int MAX_BYTES = 1024 * 1024;
    private static final byte[] CONTEXT = "protobase-mobile-release\n".getBytes(StandardCharsets.UTF_8);
    private static final Set<String> KEYS = new HashSet<>(Arrays.asList("manifest", "order", "appId", "fingerprint"));

    final String id;
    final byte[] bytes;
    final ReleaseManifest manifest;
    final long order;
    final String appId;
    final String fingerprint;

    private ReleaseStatement(String id, byte[] bytes, ReleaseManifest manifest, long order, String appId, String fingerprint) {
        this.id = id;
        this.bytes = bytes;
        this.manifest = manifest;
        this.order = order;
        this.appId = appId;
        this.fingerprint = fingerprint;
    }

    /** The statement `file` of the bundle `bundleId`, when it is the one that id names and `key` signed what it says. */
    static ReleaseStatement verify(byte[] file, String bundleId, PublicKey key) throws BundleRefused {
        if (!Sha256.of(file).substring(0, 16).equals(bundleId)) throw new BundleRefused("its id does not name its statement");
        return verify(file, key);
    }

    /** The statement `file` holds, when `key` signed what it says. */
    static ReleaseStatement verify(byte[] file, PublicKey key) throws BundleRefused {
        if (file.length > MAX_BYTES) throw new BundleRefused("its statement is too large");
        byte[] payload;
        byte[] signature;
        try {
            JSONObject outer = new JSONObject(new String(file, StandardCharsets.UTF_8));
            payload = Hex.decode(outer.getString("payload"), "its statement's payload");
            signature = Hex.decode(outer.getString("signature"), "its statement's signature");
        } catch (JSONException e) {
            throw new BundleRefused("its statement is malformed");
        }
        if (!signed(payload, signature, key)) throw new BundleRefused("its statement is not signed with the app's key");
        try {
            return parse(Sha256.of(file).substring(0, 16), file, new JSONObject(new String(payload, StandardCharsets.UTF_8)));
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

    private static ReleaseStatement parse(String id, byte[] file, JSONObject payload) throws JSONException, BundleRefused {
        Set<String> keys = new HashSet<>();
        for (Iterator<String> it = payload.keys(); it.hasNext(); ) keys.add(it.next());
        if (!keys.equals(KEYS)) throw new BundleRefused("its statement does not say exactly what binds it");
        Object manifest = payload.get("manifest");
        Object order = payload.get("order");
        Object appId = payload.get("appId");
        Object fingerprint = payload.get("fingerprint");
        if (!(manifest instanceof JSONArray)) throw new BundleRefused("its statement names no manifest");
        if (!(order instanceof Integer || order instanceof Long) || ((Number) order).longValue() <= 0 || ((Number) order).longValue() > ReleaseOrder.MAX) throw new BundleRefused("its statement names no order");
        if (!(appId instanceof String) || ((String) appId).isEmpty()) throw new BundleRefused("its statement names no app");
        if (!(fingerprint instanceof String) || !Hex.isHex((String) fingerprint, 16)) throw new BundleRefused("its statement names no fingerprint");
        return new ReleaseStatement(id, file, ReleaseManifest.of((JSONArray) manifest), ((Number) order).longValue(), (String) appId, (String) fingerprint);
    }
}
