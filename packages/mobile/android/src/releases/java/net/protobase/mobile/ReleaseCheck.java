package net.protobase.mobile;

import java.io.IOException;

/**
 * The page's check for a new release, through the native plugin (GuardedLiveUpdate.fetchRelease) rather than its own
 * fetch, as `<base>/release.json` is a plain static file whose host sends no CORS headers. It asks the statement as a
 * download does (ReleaseDownload: `?t=<now in ms>`, redirects within the base alone, at most 1 MiB, a 15 s timeout)
 * and names the release by its id, the first 16 hex of the sha256 of its bytes. It does not check the statement: the
 * download does, once the page asks for the release.
 */
final class ReleaseCheck {

    private ReleaseCheck() {}

    /**
     * The id of the release `base` serves now; null without a base, or when it answers anything but a 200 with a body
     * of 1 byte to 1 MiB, or nothing at all.
     */
    static String currentId(String base) {
        if (base == null || base.isEmpty()) return null;
        try {
            byte[] statement = ReleaseDownload.readStatement(ReleaseDownload.openStatement(base));
            return statement.length == 0 ? null : ReleaseStatement.idOf(statement);
        } catch (BundleRefused | IOException | IllegalArgumentException e) {
            return null;
        }
    }
}
