package net.protobase.mobile;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.PublicKey;
import java.util.List;
import java.util.Map;

/**
 * Takes the release the app's release base serves (ReleaseBase), in place of the stock downloader, which joins a
 * manifest's hrefs to its path unchecked and checks each file only against its own signature (LiveUpdate.java:817-872
 * of @capawesome/capacitor-live-update 8.7.1). `statement()` fetches `<base>/release.json` and checks it against the
 * key and this binary; `fill()` checks every href of its manifest against the folder, then fetches each file,
 * `<base>/<href>`, hashed as it is written and refused unless it is the one the manifest names. Only a 200 of the
 * address itself is an answer: a redirect is none. One file that is not the one the manifest names refuses the whole
 * release, which the app's next check takes again.
 */
final class ReleaseDownload {

    private static final int TIMEOUT_MS = 30_000;

    private final String base;
    private final PublicKey key;
    private final ReleaseBinary binary;

    ReleaseDownload(String base, PublicKey key, ReleaseBinary binary) {
        this.base = base;
        this.key = key;
        this.binary = binary;
    }

    /** The statement of the release the base serves now, signed with the key, for this binary. */
    ReleaseStatement statement() throws BundleRefused, IOException {
        HttpURLConnection connection = open(base + "/" + ReleaseStatement.FILE, ReleaseStatement.FILE);
        try (InputStream in = connection.getInputStream()) {
            String signature = signatureHeader(connection);
            byte[] file = Bounded.read(in, ReleaseStatement.MAX_BYTES, "its statement");
            ReleaseStatement statement = ReleaseStatement.verify(file, signature, key);
            binary.accept(statement);
            return statement;
        } finally {
            connection.disconnect();
        }
    }

    private static String signatureHeader(HttpURLConnection connection) throws BundleRefused {
        String signature = null;
        for (Map.Entry<String, List<String>> header : connection.getHeaderFields().entrySet()) {
            if (!ReleaseStatement.SIGNATURE_HEADER.equalsIgnoreCase(header.getKey())) continue;
            if (signature != null || header.getValue().size() != 1) throw new BundleRefused("its statement's signature is malformed");
            signature = header.getValue().get(0);
        }
        return signature;
    }

    /** Fills the empty folder `dir` with the release of `statement`, and checks it as a whole (BundleCheck). */
    void fill(File dir, ReleaseStatement statement) throws BundleRefused, IOException {
        statement.manifest.checkInside(dir);
        for (ReleaseManifest.Item item : statement.manifest.items) {
            File target = new File(dir, item.href);
            File parent = target.getParentFile();
            if (!parent.isDirectory() && !parent.mkdirs()) throw new IOException("Cannot create " + parent);
            HttpURLConnection connection = open(fileUrl(base, item.href), item.href);
            try {
                if (!item.checksum.equals(write(connection.getInputStream(), target, item.size))) {
                    throw new BundleRefused("its " + item.href + " is not the file its manifest names");
                }
            } finally {
                connection.disconnect();
            }
        }
        try (OutputStream out = new FileOutputStream(new File(dir, ReleaseStatement.FILE))) {
            out.write(statement.bytes);
        }
        try (OutputStream out = new FileOutputStream(new File(dir, ReleaseStatement.SIGNATURE_FILE))) {
            out.write(statement.signature.getBytes(StandardCharsets.US_ASCII));
        }
        BundleCheck.check(dir, statement.id, key, binary);
    }

    // Writes at most `size` bytes of `in` to `target`; returns their sha256, or null when there were more or fewer.
    private static String write(InputStream in, File target, long size) throws IOException {
        try (InputStream source = in; OutputStream out = new FileOutputStream(target)) {
            String checksum = Sha256.copy(source, out, size);
            return target.length() == size ? checksum : null;
        }
    }

    // What `url` answers with a 200, from the server itself: a redirect is no answer.
    private static HttpURLConnection open(String url, String what) throws BundleRefused, IOException {
        HttpURLConnection connection = (HttpURLConnection) URI.create(url).toURL().openConnection();
        connection.setInstanceFollowRedirects(false);
        connection.setUseCaches(false);
        connection.setConnectTimeout(TIMEOUT_MS);
        connection.setReadTimeout(TIMEOUT_MS);
        int status = connection.getResponseCode();
        if (status != HttpURLConnection.HTTP_OK) {
            connection.disconnect();
            throw new BundleRefused("the server answered " + status + " for " + what);
        }
        return connection;
    }

    /** The address of the file `href` under `base`: each segment of the href percent-encoded but for RFC 3986's unreserved characters. */
    static String fileUrl(String base, String href) {
        StringBuilder url = new StringBuilder(base);
        for (String segment : href.split("/", -1)) url.append('/').append(encode(segment));
        return url.toString();
    }

    // A path segment, keeping only A-Z a-z 0-9 - . _ ~, and every other byte of its UTF-8 as %XX.
    private static String encode(String segment) {
        StringBuilder out = new StringBuilder();
        for (byte b : segment.getBytes(StandardCharsets.UTF_8)) {
            char c = (char) (b & 0xff);
            boolean unreserved = (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '-' || c == '.' || c == '_' || c == '~';
            if (unreserved) out.append(c);
            else out.append('%').append(Character.toUpperCase(Character.forDigit((c >> 4) & 0xf, 16))).append(Character.toUpperCase(Character.forDigit(c & 0xf, 16)));
        }
        return out.toString();
    }
}
