package net.protobase.mobile;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.io.UncheckedIOException;
import java.io.UnsupportedEncodingException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

/**
 * A release base on loopback, `base()`, on a plain socket so it runs on the JVM and on a device alike: answers each
 * path below it, `release.json` and each href, from what a test puts in `files`, or with a 308 redirect from
 * `redirects`, one request per connection, ignoring the query as a release base does. It records each path asked,
 * decoded, in `asked`, and each request target as sent, query and all, in `targets`; `beforeAnswer`, when set, runs
 * with each path before it is answered, so a test can switch releases mid-download.
 */
final class ReleaseServer implements AutoCloseable {

    static final String BASE_PATH = "/api/mobile";

    final Map<String, byte[]> files = Collections.synchronizedMap(new HashMap<>());
    final Map<String, String> redirects = Collections.synchronizedMap(new HashMap<>());
    final List<String> asked = Collections.synchronizedList(new ArrayList<>());
    final List<String> targets = Collections.synchronizedList(new ArrayList<>());
    volatile Consumer<String> beforeAnswer;
    private final ServerSocket socket;

    ReleaseServer(int port) throws IOException {
        socket = new ServerSocket(port, 50, InetAddress.getByName("127.0.0.1"));
        Thread thread = new Thread(this::serve, "release-server");
        thread.setDaemon(true);
        thread.start();
    }

    ReleaseServer() throws IOException {
        this(0);
    }

    private void serve() {
        while (!socket.isClosed()) {
            try (Socket client = socket.accept()) {
                answer(client);
            } catch (IOException e) {
                if (socket.isClosed()) return;
                throw new UncheckedIOException(e);
            }
        }
    }

    private void answer(Socket client) throws IOException {
        BufferedReader in = new BufferedReader(new InputStreamReader(client.getInputStream(), StandardCharsets.ISO_8859_1));
        String line = in.readLine();
        for (String header = in.readLine(); header != null && !header.isEmpty(); header = in.readLine()) {}
        OutputStream out = client.getOutputStream();
        String target = line == null ? "" : line.split(" ")[1];
        targets.add(target);
        if (!target.startsWith(BASE_PATH + "/")) {
            respond(out, "404 Not Found", "", null);
            return;
        }
        int query = target.indexOf('?');
        String path = decode(target.substring(BASE_PATH.length() + 1, query < 0 ? target.length() : query));
        asked.add(path);
        Consumer<String> before = beforeAnswer;
        if (before != null) before.accept(path);
        String location = redirects.get(path);
        byte[] body = files.get(path);
        if (location != null) respond(out, "308 Permanent Redirect", "Location: " + location + "\r\n", null);
        else if (body == null) respond(out, "404 Not Found", "", null);
        else respond(out, "200 OK", "", body);
    }

    private static void respond(OutputStream out, String status, String headers, byte[] body) throws IOException {
        byte[] content = body == null ? new byte[0] : body;
        out.write(("HTTP/1.1 " + status + "\r\n" + headers + "Content-Length: " + content.length + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.ISO_8859_1));
        out.write(content);
        out.flush();
    }

    // A path's percent-encoding, in which a + is itself.
    private static String decode(String value) throws UnsupportedEncodingException {
        return URLDecoder.decode(value.replace("+", "%2B"), "UTF-8");
    }

    /** The release base, `http://127.0.0.1:<port>/api/mobile`. */
    String base() {
        return "http://127.0.0.1:" + socket.getLocalPort() + BASE_PATH;
    }

    /** Serves `release` as the base's current one: its statement as `release.json` and each file at its href. */
    void serve(TestRelease release) {
        files.put(ReleaseStatement.FILE, release.statement);
        for (Map.Entry<String, byte[]> file : release.files.entrySet()) files.put(file.getKey(), file.getValue());
    }

    @Override
    public void close() throws IOException {
        socket.close();
    }
}
