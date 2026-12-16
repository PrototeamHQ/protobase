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
        String pointer = ReleasePointer.url(server.siteUrl(), TestRelease.APP_ID);
        return new HostedReleases(KEY.getPublic(), new ReleaseBinary(TestRelease.APP_ID, null, null), builtIn, ReleasePointer.at(pointer), ReleaseLocation.site(server.siteUrl()), storage);
    }

    private HostedReleases hosted() {
        return hosted(BUILT_IN);
    }

    private TestRelease offer(long order) {
        TestRelease release = TestRelease.shell(KEY, new long[] { order, 0 }, TestRelease.files("index.html", "<p>" + order + "</p>", "assets/a-" + order + ".js", "a"), TestRelease.APP_ID);
        server.serveSite(release, TestRelease.APP_ID);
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
        assertEquals(HostedCheck.Kind.UNCHANGED, check(releases).kind);
    }

    @Test
    public void noAnswerOrARequiredReleaseChangesNothing() throws Exception {
        HostedReleases releases = hosted();
        assertEquals(HostedCheck.Kind.UNCHANGED, check(releases).kind);
        TestRelease release = offer(2000);
        server.site.put("apps/" + TestRelease.APP_ID + "/release.json", ("{\"bundleId\":\"" + release.bundleId + "\",\"required\":true}").getBytes(StandardCharsets.UTF_8));
        assertEquals(HostedCheck.Kind.UNCHANGED, check(releases).kind);
        assertNull(releases.nextFiles());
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
        TestRelease other = TestRelease.shell(KEY, new long[] { 5000, 0 }, TestRelease.files("index.html", "x"), "com.example.other");
        server.serveSite(other, TestRelease.APP_ID);
        assertEquals("it is a release of another app", check(releases).reason);
        TestRelease foreign = TestRelease.shell(TestRelease.newKey(), new long[] { 6000, 0 }, TestRelease.files("index.html", "x"), TestRelease.APP_ID);
        server.serveSite(foreign, TestRelease.APP_ID);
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
            { "http://shell.example.com", key, "{\"builtAt\":1000}", TestRelease.APP_ID, "https site" },
            { "https://shell.example.com", key, "{\"builtAt\":1000}", "../x", "app's id" },
            { "https://shell.example.com", "nope", "{\"builtAt\":1000}", TestRelease.APP_ID, "RSA public key" },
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
    public void thePointerNamesTheAppAndTakesOnlyAReleaseToRun() {
        assertEquals("https://shell.example.com/apps/com.example.shop/release.json", ReleasePointer.url("https://shell.example.com", "com.example.shop"));
        for (String appId : new String[] { "", "../x", "a/b", ".hidden", null }) assertNull(ReleasePointer.url("https://s", appId));
        assertEquals("abcdef0123456789", ReleasePointer.bundleId("{\"bundleId\":\"abcdef0123456789\",\"required\":false}".getBytes(StandardCharsets.UTF_8)));
        for (String body : new String[] { "{\"bundleId\":null,\"required\":false}", "{\"bundleId\":\"a/b\",\"required\":false}", "{\"bundleId\":\"x\"}", "nope" }) {
            assertNull(body, ReleasePointer.bundleId(body.getBytes(StandardCharsets.UTF_8)));
        }
    }
}
