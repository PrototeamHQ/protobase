package net.protobase.mobile;

import static net.protobase.mobile.Refusals.refused;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.KeyPair;
import java.util.Arrays;
import java.util.Collections;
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

    private ReleaseDownload download() {
        return new ReleaseDownload(server.url(), KEY.getPublic(), TestRelease.BINARY);
    }

    private ReleaseStatement take() throws Exception {
        ReleaseStatement statement = download().statement();
        download().fill(dir, statement);
        return statement;
    }

    @Test
    public void takesTheReleaseTheBaseServesBoundToItsStatementIntoTheFolder() throws Exception {
        TestRelease release = TestRelease.of(KEY, 6, NEW);
        server.serve(release);
        ReleaseStatement statement = take();
        assertEquals(release.bundleId, statement.id);
        assertEquals(6, statement.order);
        assertEquals("a(2)", new String(Files.readAllBytes(new File(dir, "assets/a.js").toPath()), StandardCharsets.UTF_8));
        assertEquals(release.signature, new String(Files.readAllBytes(new File(dir, ReleaseStatement.SIGNATURE_FILE).toPath()), StandardCharsets.US_ASCII));
        BundleCheck.check(dir, release.bundleId, KEY.getPublic(), TestRelease.BINARY);
        assertEquals(Arrays.asList(ReleaseStatement.FILE, "assets/a.js", "assets/b.js", "index.html"), server.asked);
    }

    @Test
    public void requiresExactlyOneValidSignatureHeaderOnTheStatementResponse() throws Exception {
        server.serve(TestRelease.of(KEY, 6, NEW));
        String signature = server.signature;
        server.signature = null;
        refused("has no Protobase-Release-Signature header", () -> download().statement());
        assertEquals(Collections.singletonList(ReleaseStatement.FILE), server.asked);
        server.signature = "00";
        refused("its statement's signature is malformed", () -> download().statement());
        server.signature = signature;
        server.duplicateSignature = true;
        refused("its statement's signature is malformed", () -> download().statement());
        server.duplicateSignature = false;
        byte[] changed = (new String(server.answers.get(ReleaseStatement.FILE), StandardCharsets.UTF_8) + " ").getBytes(StandardCharsets.UTF_8);
        server.answers.put(ReleaseStatement.FILE, changed);
        refused("not signed with the app's key", () -> download().statement());
    }

    @Test
    public void refusesAStatementSignedWithAnotherKey() throws Exception {
        server.serve(TestRelease.of(TestRelease.newKey(), 6, NEW));
        refused("not signed with the app's key", () -> download().statement());
    }

    @Test
    public void refusesAReleaseForAnotherAppOrBinary() throws Exception {
        server.serve(TestRelease.of(KEY, 6, NEW, TestRelease.manifestOf(NEW), "com.example.other", TestRelease.FINGERPRINT));
        refused("a release of another app", () -> download().statement());
        server.serve(TestRelease.of(KEY, 6, NEW, TestRelease.manifestOf(NEW), TestRelease.APP_ID, "fedcba9876543210"));
        refused("a release for another binary", () -> download().statement());
    }

    @Test
    public void refusesAFileOfTheSignedReleaseAlteredOnTheWay() throws Exception {
        server.serve(TestRelease.of(KEY, 6, NEW));
        // The same size as the file the manifest names, so only its checksum tells them apart.
        server.answers.put("assets/a.js", "a(3)".getBytes(StandardCharsets.UTF_8));
        refused("its assets/a.js is not the file its manifest names", this::take);
    }

    @Test
    public void refusesAFileOfAnEarlierReleaseAsTheBaseMovesOnMidDownload() throws Exception {
        TestRelease older = TestRelease.of(KEY, 5, OLD);
        server.serve(TestRelease.of(KEY, 6, NEW));
        server.answers.put("assets/a.js", older.files.get("assets/a.js"));
        refused("its assets/a.js is not the file its manifest names", this::take);
    }

    @Test
    public void refusesTwoSignedFilesSwappedBetweenHrefs() throws Exception {
        server.serve(TestRelease.of(KEY, 6, NEW));
        server.answers.put("assets/a.js", NEW.get("assets/b.js"));
        server.answers.put("assets/b.js", NEW.get("assets/a.js"));
        refused("is not the file its manifest names", this::take);
    }

    @Test
    public void refusesAFileLargerThanItsManifestSays() throws Exception {
        server.serve(TestRelease.of(KEY, 6, NEW));
        server.answers.put("assets/a.js", "a(2)a(2)".getBytes(StandardCharsets.UTF_8));
        refused("its assets/a.js is not the file its manifest names", this::take);
    }

    @Test
    public void refusesAClimbingHrefBeforeWritingOrAskingForAnyFile() throws Exception {
        String sum = Sha256.of("evil".getBytes(StandardCharsets.UTF_8));
        String manifest = "[{\"href\":\"index.html\",\"checksum\":\"" + sum + "\",\"sizeInBytes\":4},{\"href\":\"../../escaped.js\",\"checksum\":\"" + sum + "\",\"sizeInBytes\":4}]";
        server.serve(TestRelease.of(KEY, 6, TestRelease.files("index.html", "evil", "../../escaped.js", "evil"), manifest, TestRelease.APP_ID, TestRelease.FINGERPRINT));
        refused("outside its folder", () -> download().statement());
        assertFalse(new File(temp.getRoot(), "escaped.js").exists());
        assertEquals(0, dir.list().length);
        assertEquals(Arrays.asList(ReleaseStatement.FILE), server.asked);
    }

    @Test
    public void asksForEachFileAtItsOwnPathEncoded() throws Exception {
        Map<String, byte[]> files = TestRelease.files("index.html", "<!doctype html>", "assets/a b+c%.js", "x");
        server.serve(TestRelease.of(KEY, 6, files));
        take();
        assertTrue(server.asked.contains("assets/a b+c%.js"));
        assertEquals("http://h/assets/a%20b%2Bc%25.js", ReleaseDownload.fileUrl("http://h", "assets/a b+c%.js"));
    }

    @Test
    public void followsNoRedirect() throws Exception {
        server.serve(TestRelease.of(KEY, 6, NEW));
        server.redirect = server.url() + "/" + ReleaseStatement.FILE;
        refused("the server answered 302", () -> download().statement());
    }

    @Test
    public void refusesAMissingFile() throws Exception {
        server.serve(TestRelease.of(KEY, 6, NEW));
        server.answers.remove("assets/b.js");
        refused("the server answered 404 for assets/b.js", this::take);
    }
}
