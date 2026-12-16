package net.protobase.mobile;

import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import java.util.Objects;

/**
 * Keeps page script from reading the app's files through its local server, which opens any file a request's path
 * names (AndroidProtocolHandler.java:66-87): the WebView's cookie database, with the session token in plain text,
 * lives below the app's data folder. Refused, with an empty 403:
 * - the file and content routes, `/_capacitor_file_` and `/_capacitor_content_`, which Protobase never uses;
 * - a `..` segment in the decoded path the server opens;
 * - while the server serves files from a folder (the live updater's bundle), a path whose file is not inside the
 *   live updater's bundles folder, wherever that folder came from.
 * The decoded path is the one the server reads (WebViewLocalServer.java:236-239,686-689). The server's folder is read
 * again after it answered, so a switch between the check and the read is refused too.
 *
 * It also adds the API origin's meta (ApiOriginMeta) to the app's SPA page, the text/html document a navigation to
 * `/`, `/index.html` or a path without an extension loads (WebViewLocalServer.java:425-457), whether from the binary's
 * own files or a downloaded release: as it is served, after the live updater checked the files, so they keep the
 * hashes they were built with.
 */
final class GuardedWebViewClient extends BridgeWebViewClient {

    private final Bridge bridge;
    private final File bundles;
    private final String apiOrigin;

    /** The guard of `bridge`'s local server, adding `apiOrigin`, when there is one, to the SPA page. */
    GuardedWebViewClient(Bridge bridge, File bundles, String apiOrigin) {
        super(bridge);
        this.bridge = bridge;
        this.bundles = bundles;
        this.apiOrigin = apiOrigin;
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        String decoded = request.getUrl().getPath();
        String path = decoded == null ? "" : decoded;
        String basePath = bridge.getServerBasePath();
        if (refused(path, basePath)) return forbidden();
        WebResourceResponse response = super.shouldInterceptRequest(view, request);
        // A stream left open here is the garbage collector's to close: it only happens to a request racing a switch.
        if (!Objects.equals(basePath, bridge.getServerBasePath())) return forbidden();
        if (apiOrigin != null && isSpaPage(request, path, response)) return withApiOrigin(response);
        return response;
    }

    private static boolean isSpaPage(WebResourceRequest request, String path, WebResourceResponse response) {
        if (response == null || !request.isForMainFrame() || response.getStatusCode() != 200 || response.getData() == null) return false;
        if (response.getMimeType() == null || !response.getMimeType().startsWith("text/html")) return false;
        String last = path.substring(path.lastIndexOf('/') + 1);
        return last.isEmpty() || last.equals("index.html") || !last.contains(".");
    }

    // The page with the meta added; its length changed, so any Content-Length it named is dropped. A page that cannot
    // be read is refused, as its stream is spent.
    private WebResourceResponse withApiOrigin(WebResourceResponse response) {
        byte[] page;
        try (InputStream in = response.getData()) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[16 * 1024];
            for (int read; (read = in.read(buffer)) != -1; ) out.write(buffer, 0, read);
            page = ApiOriginMeta.add(out.toByteArray(), apiOrigin);
        } catch (IOException e) {
            return forbidden();
        }
        Map<String, String> headers = new HashMap<>();
        if (response.getResponseHeaders() != null) {
            for (Map.Entry<String, String> header : response.getResponseHeaders().entrySet()) {
                if (!"Content-Length".equalsIgnoreCase(header.getKey())) headers.put(header.getKey(), header.getValue());
            }
        }
        String reason = response.getReasonPhrase() == null || response.getReasonPhrase().isEmpty() ? "OK" : response.getReasonPhrase();
        return new WebResourceResponse(response.getMimeType(), response.getEncoding(), response.getStatusCode(), reason, headers, new ByteArrayInputStream(page));
    }

    private boolean refused(String path, String basePath) {
        if (path.startsWith(Bridge.CAPACITOR_FILE_START) || path.startsWith(Bridge.CAPACITOR_CONTENT_START)) return true;
        if (Arrays.asList(path.split("/")).contains("..")) return true;
        if (basePath == null || !new File(basePath).isAbsolute()) return false;
        return !BundlesFolder.contains(bundles, new File(basePath + path));
    }

    private static WebResourceResponse forbidden() {
        return new WebResourceResponse("text/plain", "utf-8", 403, "Forbidden", Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }
}
