package net.protobase.mobile;

import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The API origin's meta tag, `<meta name="protobase-api-origin" content="<apiOrigin>">` (`apiOriginMeta` in
 * @protobase/schema), which the native layer adds to the app's SPA page as the WebView loads it, from the binary's
 * own files or a downloaded release alike, so neither a server nor the build writes it and every file keeps the hash
 * it was built with. The page reads it as it always has (`pageApiOrigin` in @protobase/ui). The origin comes from
 * `plugins.ProtobaseAuth.apiOrigin` in capacitor.config.json, beyond page script.
 */
final class ApiOriginMeta {

    static final String NAME = "protobase-api-origin";

    // Read over the page's bytes as ISO-8859-1, one char per byte, so an index is a byte offset and no byte changes.
    private static final Pattern HEAD_END = Pattern.compile("</head\\s*>", Pattern.CASE_INSENSITIVE);
    private static final Pattern META = Pattern.compile(
        "<meta\\s[^>]*\\bname\\s*=\\s*(?:\"" + NAME + "\"|'" + NAME + "'|" + NAME + "(?=[\\s/>]))",
        Pattern.CASE_INSENSITIVE
    );

    private ApiOriginMeta() {}

    /**
     * `page` with the meta naming `apiOrigin` inserted before its `</head>`; `page` itself when there is no origin, it
     * has no `</head>`, or it already has the meta, as a bundle built before the native layer added it does.
     */
    static byte[] add(byte[] page, String apiOrigin) {
        if (apiOrigin == null || apiOrigin.isEmpty()) return page;
        String text = new String(page, StandardCharsets.ISO_8859_1);
        if (META.matcher(text).find()) return page;
        Matcher end = HEAD_END.matcher(text);
        if (!end.find()) return page;
        byte[] meta = tag(apiOrigin).getBytes(StandardCharsets.UTF_8);
        byte[] out = new byte[page.length + meta.length];
        System.arraycopy(page, 0, out, 0, end.start());
        System.arraycopy(meta, 0, out, end.start(), meta.length);
        System.arraycopy(page, end.start(), out, end.start() + meta.length, page.length - end.start());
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
