package net.protobase.mobile;

import java.nio.charset.StandardCharsets;

/**
 * The API origin's meta tag, `<meta name="protobase-api-origin" content="<apiOrigin>">` (`apiOriginMeta` in
 * @protobase/schema), which the native layer adds to the app's SPA page as the WebView loads it, from the binary's
 * own files or a downloaded release alike, so neither a server nor the build writes it and every file keeps the hash
 * it was built with. The page reads it as it always has (`pageApiOrigin` in @protobase/ui). The origin comes from
 * `plugins.ProtobaseAuth.apiOrigin` in capacitor.config.json, beyond page script. It goes in even when the page
 * carries one already, so a page never names its own origin: the page refuses two. It goes right after the page's
 * leading `<!doctype html>` (any case), which checkAppPage in @protobase/server requires, or at the very start of a
 * page without one: before any page content, so nothing in the page, such as an unclosed comment, can hide it. The
 * parser opens the head for it there.
 */
final class ApiOriginMeta {

    static final String NAME = "protobase-api-origin";

    private static final String DOCTYPE = "<!doctype html>";

    private ApiOriginMeta() {}

    /**
     * `page` with the meta naming `apiOrigin` inserted after its leading doctype, or at its start without one; `page`
     * itself when there is no origin.
     */
    static byte[] add(byte[] page, String apiOrigin) {
        if (apiOrigin == null || apiOrigin.isEmpty()) return page;
        // Read over the page's bytes as ISO-8859-1, one char per byte, so an index is a byte offset and no byte changes.
        String text = new String(page, StandardCharsets.ISO_8859_1);
        int at = text.regionMatches(true, 0, DOCTYPE, 0, DOCTYPE.length()) ? DOCTYPE.length() : 0;
        byte[] meta = tag(apiOrigin).getBytes(StandardCharsets.UTF_8);
        byte[] out = new byte[page.length + meta.length];
        System.arraycopy(page, 0, out, 0, at);
        System.arraycopy(meta, 0, out, at, meta.length);
        System.arraycopy(page, at, out, at + meta.length, page.length - at);
        return out;
    }

    /** The tag naming `apiOrigin`, its value escaped for a double-quoted attribute. */
    static String tag(String apiOrigin) {
        return "<meta name=\"" + NAME + "\" content=\"" + escape(apiOrigin) + "\">";
    }

    private static String escape(String value) {
        StringBuilder out = new StringBuilder();
        for (char c : value.toCharArray()) {
            switch (c) {
                case '&': out.append("&amp;"); break;
                case '"': out.append("&quot;"); break;
                case '\'': out.append("&#39;"); break;
                case '<': out.append("&lt;"); break;
                case '>': out.append("&gt;"); break;
                default: out.append(c);
            }
        }
        return out.toString();
    }
}
