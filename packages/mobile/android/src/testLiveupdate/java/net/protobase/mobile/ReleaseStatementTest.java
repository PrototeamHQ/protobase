package net.protobase.mobile;

import static net.protobase.mobile.Refusals.refused;
import static org.junit.Assert.assertEquals;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import org.junit.Rule;
import org.junit.rules.TemporaryFolder;
import org.junit.Test;

public class ReleaseStatementTest {

    private static final KeyPair KEY = TestRelease.newKey();
    private static final String SUM = Sha256.of("x".getBytes(StandardCharsets.UTF_8));
    private static final String MANIFEST = "[{\"href\":\"index.html\",\"checksum\":\"" + SUM + "\",\"sizeInBytes\":1}]";

    @Rule
    public TemporaryFolder temp = new TemporaryFolder();

    private static String valid() {
        return TestRelease.payload(MANIFEST, 1800000000000L, "com.example.shop", "0123456789abcdef");
    }

    @Test
    public void readsWhatTheKeySignedAndNamesTheReleaseByItsBytes() throws Exception {
        TestRelease release = TestRelease.signed(KEY, valid(), TestRelease.files());
        ReleaseStatement statement = ReleaseStatement.verify(release.statement, release.signature, KEY.getPublic());
        assertEquals(Sha256.of(release.statement).substring(0, 16), statement.id);
        assertEquals(1800000000000L, statement.order);
        assertEquals("com.example.shop", statement.appId);
        assertEquals("0123456789abcdef", statement.fingerprint);
        assertEquals("index.html", statement.manifest.items.get(0).href);
        assertEquals(SUM, statement.manifest.items.get(0).checksum);
        assertEquals(1, statement.manifest.items.get(0).size);
        File dir = release.layOut(temp.getRoot());
        assertEquals(statement.id, ReleaseStatement.read(dir, release.bundleId, KEY.getPublic()).id);
    }

    @Test
    public void refusesAnotherIdThanItsOwn() throws Exception {
        TestRelease release = TestRelease.signed(KEY, valid(), TestRelease.files());
        File dir = release.layOut(temp.getRoot());
        refused("its id does not name", () -> ReleaseStatement.read(dir, "0000000000000000", KEY.getPublic()));
    }

    @Test
    public void refusesAReleaseSignedWithAnotherKey() throws Exception {
        TestRelease release = TestRelease.signed(TestRelease.newKey(), valid(), TestRelease.files());
        refused("not signed with the app's key", () -> ReleaseStatement.verify(release.statement, release.signature, KEY.getPublic()));
    }

    @Test
    public void refusesAPayloadChangedAfterSigningSuchAsARaisedOrder() throws Exception {
        TestRelease release = TestRelease.signed(KEY, valid(), TestRelease.files());
        byte[] raised = valid().replace("1800000000000", "1900000000000").getBytes(StandardCharsets.UTF_8);
        refused("not signed with the app's key", () -> ReleaseStatement.verify(raised, release.signature, KEY.getPublic()));
    }

    @Test
    public void refusesASignatureOverTheBodyWithoutTheContextLine() throws Exception {
        byte[] bytes = valid().getBytes(StandardCharsets.UTF_8);
        String signature = Hex.encode(TestRelease.sign(KEY.getPrivate(), bytes));
        refused("not signed with the app's key", () -> ReleaseStatement.verify(bytes, signature, KEY.getPublic()));
    }

    @Test
    public void refusesAMalformedOrUnsignedStatement() throws Exception {
        TestRelease release = TestRelease.signed(KEY, valid(), TestRelease.files());
        refused("has no Protobase-Release-Signature header", () -> ReleaseStatement.verify(release.statement, null, KEY.getPublic()));
        for (String signature : new String[] { "", "0", "00", "ZZ" + release.signature.substring(2), release.signature + "\n" }) {
            refused("its statement's signature is malformed", () -> ReleaseStatement.verify(release.statement, signature, KEY.getPublic()));
        }
    }

    @Test
    public void refusesASignedPayloadThatLacksOrAddsABindingOrGetsOneWrong() throws Exception {
        String[] payloads = {
            "not json",
            valid().replace(",\"order\":1800000000000", ""),
            valid().replace(",\"fingerprint\":\"0123456789abcdef\"", ""),
            valid().replace("}", ",\"extra\":1}"),
            valid().replace("1800000000000", "0"),
            valid().replace("1800000000000", "-1"),
            valid().replace("1800000000000", "1000000000000000000"),
            valid().replace("1800000000000", "1.5"),
            valid().replace("1800000000000", "[1800000000000,0]"),
            valid().replace("1800000000000", "\"1800000000000\""),
            valid().replace("0123456789abcdef", "0123456789ABCDEF"),
            valid().replace("\"com.example.shop\"", "\"\""),
            valid().replace(MANIFEST, "\"" + SUM + "\""),
            valid().replace(MANIFEST, "[{\"href\":\"release.json\",\"checksum\":\"" + SUM + "\",\"sizeInBytes\":1}]"),
        };
        for (String text : payloads) {
            TestRelease release = TestRelease.signed(KEY, text, TestRelease.files());
            refused("its", () -> ReleaseStatement.verify(release.statement, release.signature, KEY.getPublic()));
        }
    }
}
