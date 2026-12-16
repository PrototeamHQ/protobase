package net.protobase.mobile;

import static net.protobase.mobile.Refusals.refused;
import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.KeyPair;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.After;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

public class ReleaseDownloadTest {

    private static final KeyPair KEY = TestRelease.newKey();
    private static final Map<String, byte[]> OLD = TestRelease.files("index.html", "<!doctype html>old", "assets/a.js", "a(1)", "assets/b.js", "b(1)");
    private static final Map<String, byte[]> NEW = TestRelease.files("index.html", "<!doctype html>new", "assets/a.js", "a(2)", "assets/b.js", "b(1)");

    @Rule
    public TemporaryFolder temp = new TemporaryFolder();

    private ReleaseServer server;
    private File dir;

    @Before
    public void start() throws Exception {
        server = new ReleaseServer();
        dir = temp.newFolder("downloads", "one");
    }

    @After
    public void stop() throws Exception {
        server.close();
    }

    // The binary's own files, older than every release below.
    private static final long[] BUILT_IN = { 4, 0 };

    private ReleaseStatement download(OwnFiles own, long[] builtIn, long[] highest) throws Exception {
        return new ReleaseDownload(server.base(), KEY.getPublic(), TestRelease.BINARY).download(dir, own, builtIn, highest, ReleaseDownload.ANY);
    }

    private ReleaseStatement download(File current, long[] highest) throws Exception {
        return download(current == null ? OwnFiles.NONE : OwnFiles.inFolder(current), BUILT_IN, highest);
    }

    private ReleaseStatement download() throws Exception {
        return download((File) null, ReleaseOrder.NONE);
    }

    // The request targets the download sent, below the base, query and all.
    private List<String> targets() {
        List<String> targets = new ArrayList<>();
        for (String target : server.targets) targets.add(target.substring(1));
        return targets;
    }

    private static String sum(Map<String, byte[]> files, String href) {
        return Sha256.of(files.get(href));
    }

    @Test
    public void downloadsTheBasesReleaseBoundToItsStatementIntoTheFolder() throws Exception {
        TestRelease release = TestRelease.of(KEY, new long[] { 6, 0 }, NEW);
        server.serve(release);
        ReleaseStatement statement = download();
        assertEquals(release.bundleId, statement.id);
        assertArrayEquals(new long[] { 6, 0 }, statement.order);
        assertEquals("a(2)", new String(Files.readAllBytes(new File(dir, "assets/a.js").toPath()), StandardCharsets.UTF_8));
        assertArrayEquals(release.statement, Files.readAllBytes(new File(dir, ReleaseStatement.FILE).toPath()));
        assertArrayEquals(release.manifest, Files.readAllBytes(new File(dir, ReleaseManifest.FILE).toPath()));
        BundleCheck.check(dir, release.bundleId, KEY.getPublic(), TestRelease.BINARY);
    }

    @Test
    public void asksTheStatementWithTheTimeAnUnhashedFileWithItsChecksumAndAnAssetBare() throws Exception {
        TestRelease release = TestRelease.of(KEY, new long[] { 6, 0 }, NEW);
        server.serve(release);
        long before = System.currentTimeMillis();
        download();
        List<String> targets = targets();
        assertEquals(4, targets.size());
        assertTrue(targets.get(0), targets.get(0).matches("release\\.json\\?t=[0-9]+"));
        long asked = Long.parseLong(targets.get(0).substring("release.json?t=".length()));
        assertTrue(asked >= before && asked <= System.currentTimeMillis());
        assertEquals("assets/a.js", targets.get(1));
        assertEquals("assets/b.js", targets.get(2));
        assertEquals("index.html?h=" + sum(NEW, "index.html"), targets.get(3));
    }

    @Test
    public void asksEachFileAtItsHrefEachSegmentPercentEncoded() throws Exception {
        Map<String, byte[]> files = TestRelease.files("index.html", "<p>", "assets/a b+c~*'é.js", "a", "sub dir/x?.html", "x");
        TestRelease release = TestRelease.of(KEY, new long[] { 6, 0 }, files);
        server.serve(release);
        download();
        List<String> targets = targets();
        assertTrue(targets.contains("assets/a%20b%2Bc~%2A%27%C3%A9.js"));
        assertTrue(targets.contains("sub%20dir/x%3F.html?h=" + sum(files, "sub dir/x?.html")));
        assertEquals("a", new String(Files.readAllBytes(new File(dir, "assets/a b+c~*'é.js").toPath()), StandardCharsets.UTF_8));
    }

    @Test
    public void addressesEncodeAllButUnreservedCharactersOfEachSegment() {
        String sum = Sha256.of(new byte[0]);
        assertEquals("https://s.example/x/A-z_0.9~/%3F%23%25%26%3D%3A%40%20%E2%82%AC?h=" + sum, ReleaseDownload.fileUrl("https://s.example", new ReleaseManifest.Item("x/A-z_0.9~/?#%&=:@ €", sum, 0)));
        assertEquals("https://s.example/assets/a%20b.js", ReleaseDownload.fileUrl("https://s.example", new ReleaseManifest.Item("assets/a b.js", sum, 0)));
        assertEquals("https://s.example/assetsx.js?h=" + sum, ReleaseDownload.fileUrl("https://s.example", new ReleaseManifest.Item("assetsx.js", sum, 0)));
        assertEquals("https://s.example/release.json?t=1700000000000", ReleaseDownload.statementUrl("https://s.example", 1700000000000L));
    }

    @Test
    public void refusesAReleaseOlderThanOneTheAppDownloadedBeforeAskingForAnyFile() throws Exception {
        TestRelease older = TestRelease.of(KEY, new long[] { 5, 0 }, OLD);
        server.serve(older);
        refused("older than a release the app downloaded", () -> download((File) null, new long[] { 6, 0 }));
        assertEquals(0, dir.list().length);
        assertEquals(1, server.asked.size());
    }

    @Test
    public void refusesAReleaseNotNewerThanTheBuiltInFilesBeforeWritingAnyFile() throws Exception {
        TestRelease older = TestRelease.of(KEY, new long[] { 5, 0 }, OLD);
        server.serve(older);
        refused("not newer than the app's built-in files", () -> download(OwnFiles.NONE, new long[] { 6, 0 }, ReleaseOrder.NONE));
        refused("not newer than the app's built-in files", () -> download(OwnFiles.NONE, new long[] { 5, 0 }, ReleaseOrder.NONE));
        assertFalse(new File(dir, "index.html").exists());
    }

    @Test
    public void refusesAStatementSignedWithAnotherKey() throws Exception {
        server.serve(TestRelease.of(TestRelease.newKey(), new long[] { 6, 0 }, NEW));
        refused("not signed with the app's key", this::download);
        assertEquals(1, server.asked.size());
    }

    @Test
    public void aBaseThatAnswersNoStatementIsNoAnswer() throws Exception {
        try {
            download();
            throw new AssertionError("downloaded");
        } catch (ReleaseDownload.NoAnswer e) {
            assertEquals(1, server.asked.size());
        }
    }

    @Test
    public void refusesAStatementOverOneMebibyte() throws Exception {
        server.files.put(ReleaseStatement.FILE, new byte[ReleaseStatement.MAX_BYTES + 1]);
        refused("its statement is larger than", this::download);
    }

    @Test
    public void goesOnOnlyWithAReleaseItWants() throws Exception {
        TestRelease release = TestRelease.of(KEY, new long[] { 6, 0 }, NEW);
        server.serve(release);
        ReleaseDownload download = new ReleaseDownload(server.base(), KEY.getPublic(), TestRelease.BINARY);
        assertNull(download.download(dir, OwnFiles.NONE, BUILT_IN, ReleaseOrder.NONE, id -> !id.equals(release.bundleId)));
        refused("it was rolled back", () -> download.download(dir, OwnFiles.NONE, BUILT_IN, ReleaseOrder.NONE, id -> {
            throw new BundleRefused("it was rolled back");
        }));
        assertEquals(2, server.asked.size());
        assertEquals(0, dir.list().length);
    }

    @Test
    public void copiesTheFilesTheBinaryHasAndFetchesOnlyTheOthers() throws Exception {
        TestRelease release = TestRelease.of(KEY, new long[] { 6, 0 }, NEW);
        server.serve(release);
        // The binary's own files, by checksum, as GuardedLiveUpdate opens them from its assets.
        Map<String, byte[]> own = new HashMap<>();
        for (byte[] content : OLD.values()) own.put(Sha256.of(content), content);
        // A copy that does not hash to what it is listed under is fetched instead.
        own.put(Sha256.of(NEW.get("index.html")), "<!doctype html>evil".getBytes(StandardCharsets.UTF_8));
        download(checksum -> own.containsKey(checksum) ? new ByteArrayInputStream(own.get(checksum)) : null, BUILT_IN, ReleaseOrder.NONE);
        assertTrue(server.asked.contains("assets/a.js"));
        assertTrue(server.asked.contains("index.html"));
        assertFalse(server.asked.contains("assets/b.js"));
        assertEquals("<!doctype html>new", new String(Files.readAllBytes(new File(dir, "index.html").toPath()), StandardCharsets.UTF_8));
        BundleCheck.check(dir, release.bundleId, KEY.getPublic(), TestRelease.BINARY);
    }

    @Test
    public void copiesAFileTheRunningBundleHasByItsContentAndFetchesOneItAltered() throws Exception {
        TestRelease older = TestRelease.of(KEY, new long[] { 5, 0 }, OLD);
        File current = older.layOut(temp.newFolder("bundles"));
        TestRelease newer = TestRelease.of(KEY, new long[] { 6, 0 }, NEW);
        server.serve(newer);
        server.files.remove("assets/b.js");
        download(current, ReleaseOrder.NONE);
        assertFalse(server.asked.contains("assets/b.js"));

        // The running bundle's copy altered on disk: fetched instead, and refused when the server has none.
        dir = temp.newFolder("downloads", "two");
        server.asked.clear();
        TestRelease.write(new File(current, "assets/b.js"), "b(9)");
        refused("the server answered 404 for assets/b.js", () -> download(current, ReleaseOrder.NONE));
        assertTrue(server.asked.contains("assets/b.js"));
    }

    @Test
    public void refusesAClimbingHrefBeforeWritingOrAskingForAnyFile() throws Exception {
        String sum = Sha256.of("evil".getBytes(StandardCharsets.UTF_8));
        byte[] manifest = ("[{\"href\":\"index.html\",\"checksum\":\"" + sum + "\",\"sizeInBytes\":4},{\"href\":\"../../escaped.js\",\"checksum\":\"" + sum + "\",\"sizeInBytes\":4}]").getBytes(StandardCharsets.UTF_8);
        TestRelease release = TestRelease.of(KEY, new long[] { 6, 0 }, TestRelease.files("index.html", "evil"), manifest, TestRelease.APP_ID);
        server.serve(release);
        refused("outside its folder", this::download);
        assertFalse(new File(temp.getRoot(), "escaped.js").exists());
        assertEquals(0, dir.list().length);
        assertEquals(1, server.asked.size());
    }

    @Test
    public void refusesAReleaseForAnotherAppAndTakesOneThatNamesNone() throws Exception {
        server.serve(TestRelease.of(KEY, new long[] { 6, 0 }, NEW, "com.example.other"));
        refused("another app", this::download);
        TestRelease shell = TestRelease.shell(KEY, new long[] { 6, 0 }, NEW);
        server.serve(shell);
        assertEquals(shell.bundleId, download().id);
    }

    @Test
    public void startsOnceMoreQuietlyWhenTheBaseSwitchedReleasesMidDownload() throws Exception {
        TestRelease a = TestRelease.of(KEY, new long[] { 6, 0 }, OLD);
        TestRelease b = TestRelease.of(KEY, new long[] { 7, 0 }, NEW);
        server.serve(a);
        // B goes live once A's statement is read and before its files are asked.
        server.beforeAnswer = path -> {
            if (path.startsWith("assets/")) {
                server.beforeAnswer = null;
                server.serve(b);
            }
        };
        ReleaseStatement statement = download();
        assertEquals(b.bundleId, statement.id);
        assertArrayEquals(new long[] { 7, 0 }, statement.order);
        assertEquals("<!doctype html>new", new String(Files.readAllBytes(new File(dir, "index.html").toPath()), StandardCharsets.UTF_8));
        assertArrayEquals(b.statement, Files.readAllBytes(new File(dir, ReleaseStatement.FILE).toPath()));
        BundleCheck.check(dir, b.bundleId, KEY.getPublic(), TestRelease.BINARY);
        assertEquals(2, server.asked.stream().filter(ReleaseStatement.FILE::equals).count());
    }

    @Test
    public void refusesAFileThatStillIsNotTheManifestsAfterOneRetry() throws Exception {
        TestRelease release = TestRelease.of(KEY, new long[] { 6, 0 }, NEW);
        server.serve(release);
        // The same size as the file the manifest names, so only its checksum tells them apart.
        server.files.put("assets/a.js", "a(3)".getBytes(StandardCharsets.UTF_8));
        refused("its assets/a.js is not the file its manifest names", this::download);
        assertEquals(2, server.asked.stream().filter(ReleaseStatement.FILE::equals).count());
        assertEquals(2, server.asked.stream().filter("assets/a.js"::equals).count());
    }

    @Test
    public void refusesTwoSignedFilesSwappedBetweenHrefsOrALargerFile() throws Exception {
        TestRelease release = TestRelease.of(KEY, new long[] { 6, 0 }, NEW);
        server.serve(release);
        server.files.put("assets/a.js", NEW.get("assets/b.js"));
        server.files.put("assets/b.js", NEW.get("assets/a.js"));
        refused("is not the file its manifest names", this::download);
        server.serve(release);
        server.files.put("assets/a.js", "a(2)a(2)".getBytes(StandardCharsets.UTF_8));
        refused("its assets/a.js is not the file its manifest names", this::download);
    }

    // A download by an app that pins no key and so takes unsigned releases.
    private ReleaseStatement downloadUnsigned(long[] highest) throws Exception {
        return new ReleaseDownload(server.base(), null, TestRelease.BINARY).download(dir, OwnFiles.NONE, BUILT_IN, highest, ReleaseDownload.ANY);
    }

    @Test
    public void withoutAKeyDownloadsAnUnsignedReleaseOrASignedOneAlike() throws Exception {
        TestRelease release = TestRelease.unsigned(new long[] { 6, 0 }, NEW);
        server.serve(release);
        assertEquals(release.bundleId, downloadUnsigned(ReleaseOrder.NONE).id);
        assertArrayEquals(release.statement, Files.readAllBytes(new File(dir, ReleaseStatement.FILE).toPath()));
        BundleCheck.check(dir, release.bundleId, null, TestRelease.BINARY);
        // Signed with a key it does not know: the signature is ignored, as there is nothing to check it against.
        TestRelease signed = TestRelease.of(TestRelease.newKey(), new long[] { 7, 0 }, NEW);
        server.serve(signed);
        dir = temp.newFolder();
        assertEquals(signed.bundleId, downloadUnsigned(ReleaseOrder.NONE).id);
    }

    @Test
    public void withAKeyRefusesAnUnsignedRelease() throws Exception {
        server.serve(TestRelease.unsigned(new long[] { 6, 0 }, NEW));
        refused("not signed with the app's key", this::download);
        assertEquals(1, server.asked.size());
    }

    @Test
    public void withoutAKeyStillRefusesAnotherAppsReleaseAnOlderOneAndAFileThatIsNotTheManifests() throws Exception {
        server.serve(TestRelease.of(null, new long[] { 6, 0 }, NEW, TestRelease.manifestOf(NEW), "com.example.other"));
        refused("another app", () -> downloadUnsigned(ReleaseOrder.NONE));
        server.serve(TestRelease.unsigned(new long[] { 5, 0 }, NEW));
        refused("older than a release the app downloaded", () -> downloadUnsigned(new long[] { 6, 0 }));
        server.serve(TestRelease.unsigned(new long[] { 6, 0 }, NEW));
        // The same size as the file the manifest names, so only its checksum tells them apart; and then one too large.
        server.files.put("assets/a.js", "a(3)".getBytes(StandardCharsets.UTF_8));
        server.asked.clear();
        refused("its assets/a.js is not the file its manifest names", () -> downloadUnsigned(ReleaseOrder.NONE));
        assertEquals(2, server.asked.stream().filter(ReleaseStatement.FILE::equals).count());
        server.files.put("assets/a.js", "a(2)a(2)".getBytes(StandardCharsets.UTF_8));
        dir = temp.newFolder();
        refused("its assets/a.js is not the file its manifest names", () -> downloadUnsigned(ReleaseOrder.NONE));
    }

    @Test
    public void followsRedirectsWithinTheBaseAlone() throws Exception {
        TestRelease release = TestRelease.of(KEY, new long[] { 6, 0 }, NEW);
        server.serve(release);
        // A static host sends `index.html` on to `<base>/`.
        server.files.put("", server.files.remove("index.html"));
        server.redirects.put("index.html", server.base() + "/");
        assertEquals(release.bundleId, download().id);
        String[] outside = {
            "http://localhost:" + URI.create(server.base()).getPort() + "/",
            server.base(),
            server.base() + "/../other/",
            server.base() + "/%2e%2e/other/",
            "https://elsewhere.example/",
        };
        for (String target : outside) {
            dir = temp.newFolder();
            server.redirects.put("index.html", target);
            server.targets.clear();
            refused("the server answered 308 for index.html", this::download);
            // The statement, assets/a.js, assets/b.js and index.html, and nothing it was sent on to: a refused redirect
            // is no mismatch, so no retry either.
            assertEquals(target, 4, server.targets.size());
        }
    }

    @Test
    public void followsAtMostThreeRedirects() throws Exception {
        TestRelease release = TestRelease.of(KEY, new long[] { 6, 0 }, NEW);
        server.serve(release);
        byte[] body = server.files.remove("index.html");
        server.redirects.put("index.html", "index2.html");
        server.redirects.put("index2.html", "index3.html");
        server.redirects.put("index3.html", "index4.html");
        server.files.put("index4.html", body);
        download();
        server.redirects.put("index4.html", "index5.html");
        server.files.put("index5.html", body);
        dir = temp.newFolder();
        refused("the server answered 308 for index.html", this::download);
    }

    @Test
    public void judgesARedirectByItsNormalizedAddress() {
        URI from = URI.create("https://s.example/b/x/index.html?h=00");
        assertEquals(URI.create("https://s.example/b/x/"), ReleaseDownload.follows("https://s.example/b", from, "./"));
        assertEquals(URI.create("https://s.example/b/y?h=00"), ReleaseDownload.follows("https://s.example/b", from, "/b/x/../y?h=00"));
        assertNull(ReleaseDownload.follows("https://s.example", from, "/../x"));
        for (String location : new String[] { "../../bc/x", "/b", "/b/%2E%2E/x", "https://s.example:444/b/x", "http://s.example/b/x", "::" }) {
            assertNull(location, ReleaseDownload.follows("https://s.example/b", from, location));
        }
    }
}
