package net.protobase.mobile;

import static net.protobase.mobile.Refusals.refused;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.io.File;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

public class ReleaseManifestTest {

    private static final String SUM = Sha256.of(new byte[0]);

    @Rule
    public TemporaryFolder temp = new TemporaryFolder();

    private static JSONArray manifest(String href) {
        return new JSONArray().put(new JSONObject().put("href", href).put("checksum", SUM).put("sizeInBytes", 0));
    }

    @Test
    public void readsEachFileByHrefWithItsChecksumAndSize() throws Exception {
        ReleaseManifest manifest = ReleaseManifest.of(manifest("assets/index-abc 1.js"));
        assertEquals(1, manifest.items.size());
        assertEquals("assets/index-abc 1.js", manifest.items.get(0).href);
        assertEquals(SUM, manifest.items.get(0).checksum);
        assertEquals(0, manifest.items.get(0).size);
    }

    @Test
    public void refusesAnHrefThatClimbsOutIsAbsoluteIsNoPlainPathOrIsTheStatements() throws Exception {
        String[] hrefs = { "../outside.txt", "assets/../../outside.txt", "/data/data/x", "a//b", "./a", "a/.", "a\\b", "a\u0000b", "", ReleaseStatement.FILE, ReleaseStatement.SIGNATURE_FILE, "Release.JSON.Sig/child" };
        for (String href : hrefs) {
            refused("outside its folder", () -> ReleaseManifest.of(manifest(href)));
        }
        assertTrue(ReleaseManifest.isRelativePath("assets/index-abc 1.js"));
        assertFalse(ReleaseManifest.isRelativePath("/index.html"));
    }

    @Test
    public void refusesAnHrefLinkedOutOfTheFolder() throws Exception {
        File outside = temp.newFolder("outside");
        File dir = temp.newFolder("bundle");
        java.nio.file.Files.createSymbolicLink(new File(dir, "assets").toPath(), outside.toPath());
        refused("outside its folder", () -> ReleaseManifest.of(manifest("assets/app.js")).checkInside(dir));
    }

    @Test
    public void refusesAMalformedOrOversizedEntry() throws Exception {
        String[] manifests = {
            "[1]",
            "[{\"href\":\"a\",\"checksum\":\"" + SUM + "\"}]",
            "[{\"href\":\"a\",\"checksum\":\"" + SUM + "\",\"sizeInBytes\":0,\"x\":1}]",
            "[{\"href\":\"a\",\"checksum\":\"00\",\"sizeInBytes\":0}]",
            "[{\"href\":\"a\",\"checksum\":\"" + SUM + "\",\"sizeInBytes\":-1}]",
            "[{\"href\":\"a\",\"checksum\":\"" + SUM + "\",\"sizeInBytes\":1.5}]",
            "[{\"href\":\"a\",\"checksum\":\"" + SUM + "\",\"sizeInBytes\":" + (ReleaseManifest.MAX_FILE_BYTES + 1) + "}]",
            "[{\"href\":\"a\",\"checksum\":\"" + SUM + "\",\"sizeInBytes\":0},{\"href\":\"a\",\"checksum\":\"" + SUM + "\",\"sizeInBytes\":0}]",
        };
        for (String text : manifests) {
            refused("its ", () -> ReleaseManifest.of(new JSONArray(text)));
        }
    }
}
