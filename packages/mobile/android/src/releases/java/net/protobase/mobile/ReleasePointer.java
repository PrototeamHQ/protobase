package net.protobase.mobile;

import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Asks a static site that serves the shell release which release app `appId` should run: `GET
 * <site>/apps/<appId>/release.json`, its pointer (`shellReleasePointer` in @protobase/schema), with no cache. Anything
 * but a 200 holding the answer, no network or the timeout is no answer, nor is a required release, which the shell's
 * rules skip. The answer is not signed: it only names a release, whose statement the guard checks.
 */
final class ReleasePointer {

    /** What a check asks: the id of the release to run, or null for none or no answer. */
    interface Asking {
        String bundleId();
    }

    private static final int TIMEOUT_MS = 15_000;
    private static final int MAX_BYTES = 64 * 1024;
    // An app id: letters, digits, dots, - and _, not starting with a dot, as the site's path takes it.
    private static final Pattern APP_ID = Pattern.compile("[A-Za-z0-9_-][A-Za-z0-9._-]*");

    private ReleasePointer() {}

    /** The pointer's address of app `appId` on the site at `site`, or null when they make none. */
    static String url(String site, String appId) {
        if (appId == null || !APP_ID.matcher(appId).matches()) return null;
        return site + "/apps/" + appId + "/release.json";
    }

    /** Asks the pointer at `url`. */
    static Asking at(String url) {
        return () -> {
            try {
                HttpURLConnection connection = (HttpURLConnection) URI.create(url).toURL().openConnection();
                connection.setInstanceFollowRedirects(false);
                connection.setUseCaches(false);
                connection.setConnectTimeout(TIMEOUT_MS);
                connection.setReadTimeout(TIMEOUT_MS);
                if (connection.getResponseCode() != HttpURLConnection.HTTP_OK) {
                    connection.disconnect();
                    return null;
                }
                try (InputStream in = connection.getInputStream()) {
                    return bundleId(Bounded.read(in, MAX_BYTES, "the pointer"));
                }
            } catch (IOException | BundleRefused | IllegalArgumentException e) {
                return null;
            }
        };
    }

    /** The release `body` names to run: `{ bundleId, required }`, none when it is required, null, or no such answer. */
    static String bundleId(byte[] body) {
        try {
            JSONObject answer = new JSONObject(new String(body, StandardCharsets.UTF_8));
            Object required = answer.opt("required");
            Object id = answer.opt("bundleId");
            if (!(required instanceof Boolean) || (Boolean) required || !(id instanceof String)) return null;
            return BundlesFolder.isBundleIdShape((String) id) ? (String) id : null;
        } catch (JSONException e) {
            return null;
        }
    }
}
