package net.protobase.mobile;

import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The API origin's meta tag, `<meta name="protobase-api-origin" content="<apiOrigin>">` (`apiOriginMeta` in
 * @protobase/schema), which the native layer adds to the app's SPA page as the WebView loads it, from the binary's
 * own files or a downloaded release alike, so neither a server nor the build writes it and every file keeps the hash
 * it was built with. The page reads it as it always has (`pageApiOrigin` in @protobase/ui). The origin comes from
 * `plugins.ProtobaseAuth.apiOrigin` in capacitor.config.json, beyond page script. It goes in even when the page
 * carries one already, so a page never names its own origin: the page refuses two. It goes right after the head's
 * start tag of a page that starts `<!doctype html>`, an optional `<html>` tag, `<head>`, with only whitespace and
 * plain attributes between them (apiOriginMetaOffset in @protobase/server, which refuses any other page): inside the
 * page's own head, keeping its attributes, and before anything the page holds, so no comment can hide it. Any other
 * page gets it at its very start, before anything it holds too.
 */
final class ApiOriginMeta {

    static final String NAME = "protobase-api-origin";

    private static final String SPACE = "[ \\t\\n\\f\\r]";
    private static final String ATTRIBUTE = SPACE + "+[^ \\t\\n\\f\\r\"'<>/=]+(?:" + SPACE + "*=" + SPACE + "*(?:\"[^\"]*\"|'[^']*'|[^ \\t\\n\\f\\r\"'=<>`]+))?";
    private static final Pattern PAGE_START = Pattern.compile(
        "^<!doctype html>" + SPACE + "*(?:<html(?:" + ATTRIBUTE + ")*" + SPACE + "*>" + SPACE + "*)?<head(?:" + ATTRIBUTE + ")*" + SPACE + "*>",
        Pattern.CASE_INSENSITIVE
    );

    private ApiOriginMeta() {}

    /**
     * `page` with the meta naming `apiOrigin` inserted right after its head's start tag, or at its very start when it
     * does not start as PAGE_START says; `page` itself when there is no origin.
     */
    static byte[] add(byte[] page, String apiOrigin) {
        if (apiOrigin == null || apiOrigin.isEmpty()) return page;
        // Read over the page's bytes as ISO-8859-1, one char per byte, so an index is a byte offset and no byte changes.
        String text = new String(page, StandardCharsets.ISO_8859_1);
        Matcher start = PAGE_START.matcher(text);
        int at = start.lookingAt() ? start.end() : 0;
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
