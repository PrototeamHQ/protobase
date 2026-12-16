package net.protobase.mobile;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URISyntaxException;
import java.nio.charset.StandardCharsets;
import java.security.PublicKey;
import java.util.Locale;

/**
 * Downloads the current release of a release base (ReleaseBase), whose files lie flat under it, into a folder, in place
 * of the stock downloader, which joins a manifest's hrefs to its path unchecked and checks each file only against its
 * own signature (LiveUpdate.java:817-872 of @capawesome/capacitor-live-update 8.7.1). First the statement,
 * `<base>/release.json`, which names the release (its id) and embeds its manifest, checked against the key (when the
 * app pins one; ReleaseStatement), this app
 * and the highest order the app downloaded, and every href against the folder before any file is fetched; then each
 * file, `<base>/<href>` (`releaseFilePath` in @protobase/schema), hashed as it is written and refused unless it is the
 * one the manifest names. A file the running bundle has with the same checksum (OwnFiles) is copied from it and hashed
 * again, so it is bound by its content, never by its href.
 *
 * As the base serves one release at a time, it may switch between the statement and a file: a file that is not the
 * one the manifest names starts the whole download once more from a fresh statement, quietly; only a second such file
 * refuses it.
 *
 * No cache serves a stale copy: the statement is asked as `release.json?t=<now in ms>`, and a file outside `assets/`,
 * whose name does not change with its content, as `<href>?h=<its checksum>`. An asset's name is its content's hash, so
 * it is asked bare.
 */
final class ReleaseDownload {

    /** The base answered no statement: anything but a 200, or no network. */
    static final class NoAnswer extends IOException {
        NoAnswer(String message) {
            super(message);
        }
    }

    /** Whether a download goes on with release `bundleId`, once its statement named it; it may refuse it instead. */
    interface Wanted {
        boolean wants(String bundleId) throws BundleRefused;
    }

    static final Wanted ANY = bundleId -> true;

    private static final int STATEMENT_TIMEOUT_MS = 15_000;
    private static final int TIMEOUT_MS = 30_000;
    // A static host sends `index.html` on to `<base>/` once; more is no answer.
    private static final int MAX_REDIRECTS = 3;
    private static final String ASSETS = "assets/";

    private final String base;
    private final PublicKey key;
    private final ReleaseBinary binary;

    ReleaseDownload(String base, PublicKey key, ReleaseBinary binary) {
        this.base = base;
        this.key = key;
        this.binary = binary;
    }

    /**
     * Fills the empty folder `dir` with the base's current release, when `wanted` wants it, copying what `own`, the
     * running bundle's files, has, and checks it as a whole: its order above the built-in files' `builtIn` and not below
     * `highest`, the highest the app downloaded. Returns its statement, or null when `wanted` did not want it. Throws
     * NoAnswer when the base answered no statement at first.
     */
    ReleaseStatement download(File dir, OwnFiles own, long[] builtIn, long[] highest, Wanted wanted) throws BundleRefused, IOException {
        byte[] file = fetchStatement(true);
        for (boolean again = false; ; again = true) {
            ReleaseStatement statement = ReleaseStatement.verify(file, ReleaseStatement.idOf(file), key);
            if (!wanted.wants(statement.id)) return null;
            binary.accept(statement);
            ReleaseOrder.acceptDownload(statement.order, builtIn, highest);
            statement.manifest.checkInside(dir);
            String mismatch = fill(dir, statement.manifest, own);
            if (mismatch == null) {
                writeBytes(new File(dir, ReleaseStatement.FILE), file);
                writeBytes(new File(dir, ReleaseManifest.FILE), statement.manifest.bytes());
                return BundleCheck.check(dir, statement.id, key, binary);
            }
            if (again) throw new BundleRefused("its " + mismatch + " is not the file its manifest names");
            File[] children = dir.listFiles();
            if (children != null) for (File child : children) BundleRemoval.delete(dir, child);
            file = fetchStatement(false);
        }
    }

    // Writes each file of `manifest` into `dir`; returns the href of the first that is not the one it names, or null.
    private String fill(File dir, ReleaseManifest manifest, OwnFiles own) throws BundleRefused, IOException {
        for (ReleaseManifest.Item item : manifest.items) {
            File target = new File(dir, item.href);
            File parent = target.getParentFile();
            if (!parent.isDirectory() && !parent.mkdirs()) throw new IOException("Cannot create " + parent);
            InputStream copy = own.open(item.checksum);
            if (copy != null && item.checksum.equals(write(copy, target, item.size))) continue;
            if (!item.checksum.equals(write(open(base, fileUrl(base, item), item.href, TIMEOUT_MS), target, item.size))) return item.href;
        }
        return null;
    }

    // The statement's bytes. At first, any failure to answer one is NoAnswer; on the retry it is a failed download.
    private byte[] fetchStatement(boolean first) throws BundleRefused, IOException {
        InputStream in;
        try {
            in = openStatement(base);
        } catch (BundleRefused | IOException e) {
            if (first) throw new NoAnswer(e.getMessage());
            if (e instanceof BundleRefused) throw (BundleRefused) e;
            throw (IOException) e;
        }
        return readStatement(in);
    }

    /** The statement `base` answers now, `release.json?t=<now in ms>`, answered 200 (ReleaseCheck asks it too). */
    static InputStream openStatement(String base) throws BundleRefused, IOException {
        return open(base, statementUrl(base, System.currentTimeMillis()), ReleaseStatement.FILE, STATEMENT_TIMEOUT_MS);
    }

    /** What `in`, an answered statement, holds: at most ReleaseStatement.MAX_BYTES, refused beyond. */
    static byte[] readStatement(InputStream in) throws BundleRefused, IOException {
        try (InputStream statement = in) {
            return Bounded.read(statement, ReleaseStatement.MAX_BYTES, "its statement");
        }
    }

    // Writes at most `size` bytes of `in` to `target`; returns their sha256, or null when there were more or fewer.
    private static String write(InputStream in, File target, long size) throws IOException {
        try (InputStream source = in; OutputStream out = new FileOutputStream(target)) {
            String checksum = Sha256.copy(source, out, size);
            return target.length() == size ? checksum : null;
        }
    }

    private static void writeBytes(File target, byte[] bytes) throws IOException {
        try (OutputStream out = new FileOutputStream(target)) {
            out.write(bytes);
        }
    }

    // What `url` answers with a 200. A redirect is followed only within the base (follows), as a static host sends
    // `index.html` on to `<base>/`, and each byte is the statement's to vouch for.
    private static InputStream open(String base, String url, String what, int timeout) throws BundleRefused, IOException {
        URI target = URI.create(url);
        for (int redirects = 0; ; redirects++) {
            HttpURLConnection connection = (HttpURLConnection) target.toURL().openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setConnectTimeout(timeout);
            connection.setReadTimeout(timeout);
            int status = connection.getResponseCode();
            if (status == HttpURLConnection.HTTP_OK) return connection.getInputStream();
            String next = status / 100 == 3 && redirects < MAX_REDIRECTS ? connection.getHeaderField("Location") : null;
            connection.disconnect();
            URI resolved = next == null ? null : follows(base, target, next);
            if (resolved == null) throw new BundleRefused("the server answered " + status + " for " + what);
            target = resolved;
        }
    }

    /** The address of the statement under `base`, asked at `now` in ms, so no cache answers it. */
    static String statementUrl(String base, long now) {
        return base + "/" + ReleaseStatement.FILE + "?t=" + now;
    }

    /**
     * The address of file `item` under `base`: its href with each segment percent-encoded but for RFC 3986's
     * unreserved characters, as `releaseFilePath` encodes it, and outside `assets/` its checksum as `?h=`.
     */
    static String fileUrl(String base, ReleaseManifest.Item item) {
        StringBuilder url = new StringBuilder(base);
        for (String segment : item.href.split("/", -1)) url.append('/').append(encode(segment));
        if (!item.href.startsWith(ASSETS)) url.append("?h=").append(item.checksum);
        return url.toString();
    }

    /**
     * Where a redirect from `from` to `location` goes, when it may be followed: an address that, made absolute and
     * normalized, starts with `<base>/` and holds no step up that normalizing left, as above an origin's root, nor an
     * encoded dot a server could take for one. Null otherwise.
     */
    static URI follows(String base, URI from, String location) {
        try {
            URI target = from.resolve(new URI(location)).normalize();
            String text = target.toString();
            String path = target.getRawPath() == null ? "" : target.getRawPath();
            if (text.toLowerCase(Locale.ROOT).contains("%2e") || (path + "/").contains("/../")) return null;
            return text.startsWith(base + "/") ? target : null;
        } catch (URISyntaxException | IllegalArgumentException e) {
            return null;
        }
    }

    // A path segment, keeping only RFC 3986's unreserved characters, A-Z a-z 0-9 - . _ ~, and every other byte of its
    // UTF-8 as %XX.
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
