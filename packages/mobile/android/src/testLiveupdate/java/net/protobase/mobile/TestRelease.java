package net.protobase.mobile;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.NoSuchAlgorithmException;
import java.security.PrivateKey;
import java.security.Signature;
import java.util.Map;
import java.util.TreeMap;

/** A release as `protobase build` writes one, signed with a test key, to serve or to lay out as a bundle. */
final class TestRelease {

    static final String APP_ID = "com.example.shop";
    static final String FINGERPRINT = "0123456789abcdef";
    static final ReleaseBinary BINARY = new ReleaseBinary(APP_ID, FINGERPRINT);

    static KeyPair newKey() {
        try {
            KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
            generator.initialize(2048);
            return generator.generateKeyPair();
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    final String bundleId;
    final byte[] statement;
    final Map<String, byte[]> files;

    private TestRelease(byte[] statement, Map<String, byte[]> files) {
        this.bundleId = Sha256.of(statement).substring(0, 16);
        this.statement = statement;
        this.files = files;
    }

    static Map<String, byte[]> files(String... hrefsAndContents) {
        Map<String, byte[]> files = new TreeMap<>();
        for (int i = 0; i < hrefsAndContents.length; i += 2) files.put(hrefsAndContents[i], hrefsAndContents[i + 1].getBytes(StandardCharsets.UTF_8));
        return files;
    }

    static TestRelease of(KeyPair key, long order, Map<String, byte[]> files) {
        return of(key, order, files, manifestOf(files), APP_ID, FINGERPRINT);
    }

    /** A release of the app `appId`, for this binary otherwise, as a test app on a device has its own id. */
    static TestRelease of(KeyPair key, long order, Map<String, byte[]> files, String appId) {
        return of(key, order, files, manifestOf(files), appId, FINGERPRINT);
    }

    /** The manifest of `files`, as composeRelease lists them. */
    static String manifestOf(Map<String, byte[]> files) {
        StringBuilder items = new StringBuilder("[");
        for (Map.Entry<String, byte[]> file : files.entrySet()) {
            if (items.length() > 1) items.append(',');
            items.append("{\"href\":").append(quote(file.getKey())).append(",\"checksum\":\"").append(Sha256.of(file.getValue())).append("\",\"sizeInBytes\":").append(file.getValue().length).append('}');
        }
        return items.append(']').toString();
    }

    static TestRelease of(KeyPair key, long order, Map<String, byte[]> files, String manifest, String appId, String fingerprint) {
        return signed(key, payload(manifest, order, appId, fingerprint), files);
    }

    static String payload(String manifest, long order, String appId, String fingerprint) {
        return "{\"manifest\":" + manifest + ",\"order\":" + order + ",\"appId\":" + quote(appId) + ",\"fingerprint\":" + quote(fingerprint) + "}";
    }

    /** A statement whose payload is `payload` exactly, signed with the context line as the build signs it. */
    static TestRelease signed(KeyPair key, String payload, Map<String, byte[]> files) {
        byte[] bytes = payload.getBytes(StandardCharsets.UTF_8);
        byte[] context = "protobase-mobile-release\n".getBytes(StandardCharsets.UTF_8);
        byte[] signed = new byte[context.length + bytes.length];
        System.arraycopy(context, 0, signed, 0, context.length);
        System.arraycopy(bytes, 0, signed, context.length, bytes.length);
        return withStatement(statementOf(bytes, sign(key.getPrivate(), signed)), files);
    }

    static byte[] statementOf(byte[] payload, byte[] signature) {
        return ("{\"payload\":\"" + Hex.encode(payload) + "\",\"signature\":\"" + Hex.encode(signature) + "\"}").getBytes(StandardCharsets.UTF_8);
    }

    static TestRelease withStatement(byte[] statement, Map<String, byte[]> files) {
        return new TestRelease(statement, files);
    }

    // A JSON string of `text`, which in these tests holds no control character.
    static String quote(String text) {
        return "\"" + text.replace("\\", "\\\\").replace("\"", "\\\"") + "\"";
    }

    static byte[] sign(PrivateKey key, byte[] bytes) {
        try {
            Signature signer = Signature.getInstance("SHA256withRSA");
            signer.initSign(key);
            signer.update(bytes);
            return signer.sign();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    /** Lays the release out as a bundle folder `root/<id>`, as a finished download leaves it, and returns the folder. */
    File layOut(File root) throws IOException {
        return layOut(root, bundleId);
    }

    File layOut(File root, String id) throws IOException {
        File dir = new File(root, id);
        for (Map.Entry<String, byte[]> file : files.entrySet()) write(new File(dir, file.getKey()), file.getValue());
        write(new File(dir, ReleaseStatement.FILE), statement);
        return dir;
    }

    static void write(File file, byte[] bytes) throws IOException {
        file.getParentFile().mkdirs();
        Files.write(file.toPath(), bytes);
    }

    static void write(File file, String text) throws IOException {
        write(file, text.getBytes(StandardCharsets.UTF_8));
    }
}
