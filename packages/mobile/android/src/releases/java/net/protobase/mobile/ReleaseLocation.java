package net.protobase.mobile;

import java.io.UnsupportedEncodingException;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.URLEncoder;

/**
 * Where a release's files are: under an app's releases URL, `<releasesUrl>/<id>?href=<file>`, or on a static site that
 * serves a shell release, where `shellReleaseFile` in @protobase/schema puts them: a hashed asset at `<site>/<file>`,
 * any other file at `<site>/releases/<id>/<file>`.
 */
final class ReleaseLocation {

    private final String base;
    private final boolean site;

    private ReleaseLocation(String base, boolean site) {
        this.base = base;
        this.site = site;
    }

    static ReleaseLocation server(String releasesUrl) {
        return new ReleaseLocation(releasesUrl, false);
    }

    static ReleaseLocation site(String site) {
        return new ReleaseLocation(site, true);
    }

    /** The address of file `href` of release `bundleId`. */
    String url(String bundleId, String href) {
        if (!site) return base + "/" + bundleId + "?href=" + encode(href);
        String path = href.startsWith("assets/") ? href : "releases/" + bundleId + "/" + href;
        StringBuilder url = new StringBuilder(base);
        for (String segment : path.split("/", -1)) url.append('/').append(encode(segment));
        return url.toString();
    }

    /**
     * Where a redirect from `from` to `location` goes, when it may be followed: on a site, to an address below the
     * site's root, as a static host sends `index.html` on to its folder; never from a releases URL. Null otherwise.
     */
    URI follows(URI from, String location) {
        if (!site) return null;
        try {
            URI target = from.resolve(new URI(location)).normalize();
            return target.toString().startsWith(base + "/") ? target : null;
        } catch (URISyntaxException | IllegalArgumentException e) {
            return null;
        }
    }

    // A form value or path segment: a space as %20, which every server decodes alike, rather than `+`.
    private static String encode(String text) {
        try {
            return URLEncoder.encode(text, "UTF-8").replace("+", "%20");
        } catch (UnsupportedEncodingException e) {
            // Every runtime has UTF-8.
            throw new IllegalStateException(e);
        }
    }
}
