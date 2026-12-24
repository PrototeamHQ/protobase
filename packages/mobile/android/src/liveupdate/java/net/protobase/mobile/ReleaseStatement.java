package net.protobase.mobile;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.InvalidKeyException;
import java.security.NoSuchAlgorithmException;
import java.security.PublicKey;
import java.security.Signature;
import java.security.SignatureException;
import java.security.interfaces.RSAPublicKey;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * A release's UTF-8 JSON binding and detached signature (see mobile-release-address.ts in @protobase/schema).
 * Its bundle folder is named by the first 16 hex digits of SHA-256 of the statement bytes, which are verified
 * with the pinned key before they are parsed.
 */
final class ReleaseStatement {

    static final String FILE = "release.json";
    static final String SIGNATURE_FILE = "release.json.sig";
    static final String SIGNATURE_HEADER = "Protobase-Release-Signature";
    static final int MAX_BYTES = 1024 * 1024;
    private static final byte[] CONTEXT = "protobase-mobile-release\n".getBytes(StandardCharsets.UTF_8);
    private static final Set<String> KEYS = new HashSet<>(Arrays.asList("manifest", "order", "appId", "fingerprint"));

    final String id;
    final byte[] bytes;
    final String signature;
    final ReleaseManifest manifest;
    final long order;
    final String appId;
    final String fingerprint;

    private ReleaseStatement(String id, byte[] bytes, String signature, ReleaseManifest manifest, long order, String appId, String fingerprint) {
        this.id = id;
        this.bytes = bytes;
        this.signature = signature;
        this.manifest = manifest;
        this.order = order;
        this.appId = appId;
        this.fingerprint = fingerprint;
    }

    /** Reads and verifies both metadata files of a stored release against its folder id. */
    static ReleaseStatement read(File dir, String bundleId, PublicKey key) throws BundleRefused, IOException {
        File statementFile = new File(dir, FILE);
        File signatureFile = new File(dir, SIGNATURE_FILE);
        if (BundleRemoval.isLink(statementFile) || BundleRemoval.isLink(signatureFile)) throw new BundleRefused("its folder holds a link");
        byte[] file = Bounded.read(statementFile, MAX_BYTES, "its statement");
        byte[] signature = Bounded.read(signatureFile, signatureHexLength(key), "its statement's signature");
        if (!idOf(file).equals(bundleId)) throw new BundleRefused("its id does not name its statement");
        return verify(file, new String(signature, StandardCharsets.US_ASCII), key);
    }

    /** The statement holds when the detached signature checks against its exact bytes. */
    static ReleaseStatement verify(byte[] file, String signature, PublicKey key) throws BundleRefused {
        if (file.length > MAX_BYTES) throw new BundleRefused("its statement is too large");
        if (signature == null) throw new BundleRefused("its statement has no " + SIGNATURE_HEADER + " header");
        if (!Hex.isHex(signature, signatureHexLength(key))) throw new BundleRefused("its statement's signature is malformed");
        byte[] decoded = Hex.decode(signature, "its statement's signature");
        if (!signed(file, decoded, key)) throw new BundleRefused("its statement is not signed with the app's key");
        try {
            return parse(idOf(file), file, signature, new JSONObject(new String(file, StandardCharsets.UTF_8)));
        } catch (JSONException e) {
            throw new BundleRefused("its statement says nothing it can read");
        }
    }

    private static int signatureHexLength(PublicKey key) {
        return 2 * ((((RSAPublicKey) key).getModulus().bitLength() + 7) / 8);
    }

    private static String idOf(byte[] bytes) {
        return Sha256.of(bytes).substring(0, 16);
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

    private static ReleaseStatement parse(String id, byte[] file, String signature, JSONObject payload) throws JSONException, BundleRefused {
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
        return new ReleaseStatement(id, file, signature, ReleaseManifest.of((JSONArray) manifest), ((Number) order).longValue(), (String) appId, (String) fingerprint);
    }
}
