package net.protobase.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.KeyPair;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.junit.After;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

/** The host target: a check sets a release next, a swap serves it, and a start keeps only what passes its check. */
public class HostedReleasesTest {

    private static final KeyPair KEY = TestRelease.newKey();
    private static final long[] BUILT_IN = { 1000, 0 };

    @Rule
    public TemporaryFolder temp = new TemporaryFolder();

    private ReleaseServer server;
    private File storage;

    @Before
    public void start() throws Exception {
        server = new ReleaseServer();
        storage = temp.newFolder("hosted");
    }

    @After
    public void stop() throws Exception {
        server.close();
    }

    private HostedReleases hosted(long[] builtIn) {
        return new HostedReleases(KEY.getPublic(), new ReleaseBinary(TestRelease.APP_ID), builtIn, server.base(), storage);
    }

    private HostedReleases hosted() {
        return hosted(BUILT_IN);
    }

    // Serves a shell release of order `order` as the base's current one.
    private TestRelease offer(long order) {
        return offer(TestRelease.shell(KEY, new long[] { order, 0 }, TestRelease.files("index.html", "<p>" + order + "</p>", "assets/a-" + order + ".js", "a")));
    }

    private TestRelease offer(TestRelease release) {
        server.serve(release);
        return release;
    }

    private static HostedCheck check(HostedReleases releases) throws Exception {
        CompletableFuture<HostedCheck> outcome = new CompletableFuture<>();
        releases.check(outcome::complete);
        return outcome.get(20, TimeUnit.SECONDS);
    }

    private static String index(File folder) throws Exception {
        return new String(Files.readAllBytes(new File(folder, "index.html").toPath()), StandardCharsets.UTF_8);
    }

    @Test
    public void servesTheBinarysOwnShellUntilASwap() throws Exception {
        HostedReleases releases = hosted();
        TestRelease release = offer(2000);
        HostedCheck outcome = check(releases);
        assertEquals(HostedCheck.Kind.READY, outcome.kind);
        assertEquals(new File(storage, "bundles/" + release.bundleId), outcome.folder);
        assertNull(releases.currentFiles());
        assertTrue(releases.swap());
        assertEquals("<p>2000</p>", index(releases.currentFiles()));
        assertNull(releases.nextFiles());
        assertFalse(releases.swap());
        String base = "/";
        assertTrue(server.targets.get(0), server.targets.get(0).startsWith(base + "release.json?t="));
        assertTrue(server.targets.contains(base + "assets/a-2000.js"));
        assertTrue(server.targets.contains(base + "index.html?h=" + Sha256.of(release.files.get("index.html"))));
        // The release it serves is no new one: only its statement is asked.
        server.targets.clear();
        assertEquals(HostedCheck.Kind.UNCHANGED, check(releases).kind);
        assertEquals(1, server.targets.size());
    }

    @Test
    public void noAnswerChangesNothing() throws Exception {
        HostedReleases releases = hosted();
        assertEquals(HostedCheck.Kind.UNCHANGED, check(releases).kind);
        offer(2000);
        server.redirects.put(ReleaseStatement.FILE, "https://elsewhere.example/release.json");
        assertEquals(HostedCheck.Kind.UNCHANGED, check(releases).kind);
        assertNull(releases.nextFiles());
        assertFalse(server.asked.stream().anyMatch(path -> !path.equals(ReleaseStatement.FILE)));
    }

    @Test
    public void takesTheReleaseTheBaseSwitchedToMidDownload() throws Exception {
        HostedReleases releases = hosted();
        offer(2000);
        TestRelease b = TestRelease.shell(KEY, new long[] { 3000, 0 }, TestRelease.files("index.html", "<p>3000</p>", "assets/a-2000.js", "b"));
        server.beforeAnswer = path -> {
            if (path.startsWith("assets/")) {
                server.beforeAnswer = null;
                server.serve(b);
            }
        };
        HostedCheck outcome = check(releases);
        assertEquals(HostedCheck.Kind.READY, outcome.kind);
        assertEquals(new File(storage, "bundles/" + b.bundleId), outcome.folder);
        assertTrue(releases.swap());
        assertEquals("<p>3000</p>", index(releases.currentFiles()));
    }

    @Test
    public void aNewerReleaseReplacesTheOneSetNextAndTheSwapDeletesTheOld() throws Exception {
        HostedReleases releases = hosted();
        TestRelease first = offer(2000);
        check(releases);
        releases.swap();
        TestRelease second = offer(3000);
        check(releases);
        TestRelease third = offer(4000);
        check(releases);
        assertFalse(new File(storage, "bundles/" + second.bundleId).exists());
        assertTrue(releases.swap());
        assertEquals("<p>4000</p>", index(releases.currentFiles()));
        assertFalse(new File(storage, "bundles/" + first.bundleId).exists());
        assertEquals(third.bundleId, new File(storage, "bundles").list()[0]);
    }

    @Test
    public void refusesAnOlderReleaseAnotherAppsOrAnotherKeys() throws Exception {
        HostedReleases releases = hosted();
        offer(3000);
        check(releases);
        releases.swap();
        offer(2000);
        assertEquals("it is older than a release the app downloaded", check(releases).reason);
        offer(TestRelease.of(KEY, new long[] { 5000, 0 }, TestRelease.files("index.html", "x"), "com.example.other"));
        assertEquals("it is a release of another app", check(releases).reason);
        offer(TestRelease.shell(TestRelease.newKey(), new long[] { 6000, 0 }, TestRelease.files("index.html", "x")));
        assertEquals(HostedCheck.Kind.REFUSED, check(releases).kind);
        assertEquals("<p>3000</p>", index(releases.currentFiles()));
    }

    @Test
    public void aRestartKeepsTheSwappedReleaseOnlyWhileItPassesItsCheckAndIsAboveTheShell() throws Exception {
        TestRelease release = offer(2000);
        HostedReleases first = hosted();
        check(first);
        first.swap();
        assertEquals("<p>2000</p>", index(hosted().currentFiles()));
        assertNull(hosted(new long[] { 5000, 0 }).currentFiles());
        offer(3000);
        HostedReleases again = hosted();
        check(again);
        again.swap();
        TestRelease.write(new File(again.currentFiles(), "planted.js"), "evil");
        assertNull(hosted().currentFiles());
        assertFalse(new File(storage, "bundles/" + release.bundleId).exists());
    }

    @Test
    public void readsTheShellsOrderFromItsManifest() {
        assertEquals("1797381746589,0", ReleaseOrder.format(HostedReleases.builtInOrder("{\"protobase\":\"0.153.7\",\"builtAt\":1797381746589}".getBytes(StandardCharsets.UTF_8))));
        for (String manifest : new String[] { "{}", "{\"builtAt\":\"1\"}", "{\"builtAt\":0}", "[]" }) assertNull(HostedReleases.builtInOrder(manifest.getBytes(StandardCharsets.UTF_8)));
    }

    @Test
    public void makeRefusesAnAddressOrManifestItCannotUse() throws Exception {
        byte[] manifest = "{\"builtAt\":1000}".getBytes(StandardCharsets.UTF_8);
        String key = "-----BEGIN PUBLIC KEY-----\n" + java.util.Base64.getEncoder().encodeToString(KEY.getPublic().getEncoded()) + "\n-----END PUBLIC KEY-----";
        HostedReleases.make(new HostedReleaseSettings("https://shell.example.com/", key), manifest, temp.newFolder(), TestRelease.APP_ID, false);
        String[][] refusals = {
            { "https://shell.example.com", key, "{}", TestRelease.APP_ID, "built shell" },
            { "http://shell.example.com", key, "{\"builtAt\":1000}", TestRelease.APP_ID, "https release base" },
            { "https://shell.example.com", key, "{\"builtAt\":1000}", "", "app's id" },
            { "https://shell.example.com", "nope", "{\"builtAt\":1000}", TestRelease.APP_ID, "RSA public key" },
            // The shell release is always signed: a host pins its key.
            { "https://shell.example.com", null, "{\"builtAt\":1000}", TestRelease.APP_ID, "public key of the shell release's signing key" },
        };
        for (String[] refusal : refusals) {
            try {
                HostedReleases.make(new HostedReleaseSettings(refusal[0], refusal[1]), refusal[2].getBytes(StandardCharsets.UTF_8), temp.newFolder(), refusal[3], false);
                throw new AssertionError("made with " + String.join(", ", refusal));
            } catch (HostedReleases.Refusal e) {
                assertTrue(e.getMessage(), e.getMessage().contains(refusal[4]));
            }
        }
    }

    @Test
    public void takesAReleaseThatNamesTheHostsOwnApp() throws Exception {
        HostedReleases releases = hosted();
        offer(TestRelease.of(KEY, new long[] { 2000, 0 }, TestRelease.files("index.html", "<p>own</p>"), TestRelease.APP_ID));
        assertEquals(HostedCheck.Kind.READY, check(releases).kind);
        assertTrue(releases.swap());
        assertEquals("<p>own</p>", index(releases.currentFiles()));
    }

    @Test
    public void theSettingsDropTrailingSlashes() {
        assertEquals("https://shell.example.com", new HostedReleaseSettings("https://shell.example.com//", "k").base);
        assertEquals("https://s.example/shell", new HostedReleaseSettings("https://s.example/shell/", "k").base);
    }
}
