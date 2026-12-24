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

/**
 * An app's origin on loopback, its release base, on a plain socket so it runs on the JVM and on a device alike: answers
 * `GET /<path>` from what a test puts in `answers` by the decoded path, one request per connection, and records each
 * path asked.
 */
final class ReleaseServer implements AutoCloseable {

    final Map<String, byte[]> answers = Collections.synchronizedMap(new HashMap<>());
    final List<String> asked = Collections.synchronizedList(new ArrayList<>());
    volatile String redirect;
    volatile String signature;
    volatile boolean duplicateSignature;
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
        if (!target.startsWith("/") || target.contains("?")) {
            respond(out, "404 Not Found", "", null);
            return;
        }
        String key = decode(target.substring(1));
        asked.add(key);
        if (redirect != null) {
            respond(out, "302 Found", "Location: " + redirect + "\r\n", null);
            return;
        }
        byte[] body = answers.get(key);
        String value = signature;
        String headers = key.equals(ReleaseStatement.FILE) && value != null ? ReleaseStatement.SIGNATURE_HEADER + ": " + value + "\r\n" : "";
        if (duplicateSignature) headers += headers;
        if (body == null) respond(out, "404 Not Found", "", null);
        else respond(out, "200 OK", headers, body);
    }

    private static void respond(OutputStream out, String status, String headers, byte[] body) throws IOException {
        byte[] content = body == null ? new byte[0] : body;
        out.write(("HTTP/1.1 " + status + "\r\n" + headers + "Content-Length: " + content.length + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.ISO_8859_1));
        out.write(content);
        out.flush();
    }

    // A path's percent-encoding decoded, `+` kept, as a static host maps it to a file.
    private static String decode(String value) throws UnsupportedEncodingException {
        return URLDecoder.decode(value.replace("+", "%2B"), "UTF-8");
    }

    String url() {
        return "http://127.0.0.1:" + socket.getLocalPort();
    }

    /** Serves `release` as an app's origin serves the files its build wrote: release.json and each file at its path. */
    void serve(TestRelease release) {
        answers.clear();
        answers.put(ReleaseStatement.FILE, release.statement);
        answers.put(ReleaseStatement.SIGNATURE_FILE, release.signature.getBytes(StandardCharsets.US_ASCII));
        signature = release.signature;
        answers.putAll(release.files);
    }

    @Override
    public void close() throws IOException {
        socket.close();
    }
}
