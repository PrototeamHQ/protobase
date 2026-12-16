package net.protobase.mobile;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Arrays;

/**
 * A release base, which the live updaters ask for a release and download it from: an app's own server,
 * `<api origin>/api/mobile` (`mobileReleaseBasePath` in @protobase/schema), as `plugins.LiveUpdate.releaseBase` names
 * it, or the static site that serves Protobase's shell release to host apps. It serves one release at a time, flat:
 * its statement at `<base>/release.json` (ReleaseStatement) and each of its files at `<base>/<href>` (ReleaseDownload).
 */
final class ReleaseBase {

    private ReleaseBase() {}

    /**
     * Whether `base` is a bare origin and path over https, or, in a debuggable build alone, which is what
     * `protobase mobile run` installs, over plain http to the device itself, where no one sits on the path.
     */
    static boolean isAllowed(String base, boolean debuggable) {
        if (base == null) return false;
        URI uri;
        try {
            uri = new URI(base);
        } catch (URISyntaxException e) {
            return false;
        }
        if (uri.getHost() == null || uri.getRawUserInfo() != null || uri.getRawQuery() != null || uri.getRawFragment() != null) return false;
        if ("https".equals(uri.getScheme())) return true;
        if (!debuggable) return false;
        return "http".equals(uri.getScheme()) && Arrays.asList("localhost", "127.0.0.1", "[::1]").contains(uri.getHost());
    }
}
