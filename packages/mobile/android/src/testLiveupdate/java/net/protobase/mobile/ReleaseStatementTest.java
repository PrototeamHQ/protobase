package net.protobase.mobile;

import static net.protobase.mobile.Refusals.refused;
import static org.junit.Assert.assertEquals;

import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import org.json.JSONObject;
import org.junit.Test;

public class ReleaseStatementTest {

    private static final KeyPair KEY = TestRelease.newKey();
    private static final String SUM = Sha256.of("x".getBytes(StandardCharsets.UTF_8));
    private static final String MANIFEST = "[{\"href\":\"index.html\",\"checksum\":\"" + SUM + "\",\"sizeInBytes\":1}]";

    private static String valid() {
        return TestRelease.payload(MANIFEST, 1800000000000L, "com.example.shop", "0123456789abcdef");
    }

    @Test
    public void readsWhatTheKeySignedAndNamesTheReleaseByItsBytes() throws Exception {
        TestRelease release = TestRelease.signed(KEY, valid(), TestRelease.files());
        ReleaseStatement statement = ReleaseStatement.verify(release.statement, KEY.getPublic());
        assertEquals(Sha256.of(release.statement).substring(0, 16), statement.id);
        assertEquals(1800000000000L, statement.order);
        assertEquals("com.example.shop", statement.appId);
        assertEquals("0123456789abcdef", statement.fingerprint);
        assertEquals("index.html", statement.manifest.items.get(0).href);
        assertEquals(SUM, statement.manifest.items.get(0).checksum);
        assertEquals(1, statement.manifest.items.get(0).size);
        assertEquals(statement.id, ReleaseStatement.verify(release.statement, release.bundleId, KEY.getPublic()).id);
    }

    @Test
    public void refusesAnotherIdThanItsOwn() throws Exception {
        TestRelease release = TestRelease.signed(KEY, valid(), TestRelease.files());
        refused("its id does not name", () -> ReleaseStatement.verify(release.statement, "0000000000000000", KEY.getPublic()));
    }

    @Test
    public void refusesAReleaseSignedWithAnotherKey() throws Exception {
        TestRelease release = TestRelease.signed(TestRelease.newKey(), valid(), TestRelease.files());
        refused("not signed with the app's key", () -> ReleaseStatement.verify(release.statement, KEY.getPublic()));
    }

    @Test
    public void refusesAPayloadChangedAfterSigningSuchAsARaisedOrder() throws Exception {
        TestRelease release = TestRelease.signed(KEY, valid(), TestRelease.files());
        JSONObject outer = new JSONObject(new String(release.statement, StandardCharsets.UTF_8));
        byte[] raised = valid().replace("1800000000000", "1900000000000").getBytes(StandardCharsets.UTF_8);
        byte[] forged = TestRelease.statementOf(raised, Hex.decode(outer.getString("signature"), "signature"));
        refused("not signed with the app's key", () -> ReleaseStatement.verify(forged, KEY.getPublic()));
    }

    @Test
    public void refusesASignatureOverThePayloadWithoutTheContextLine() throws Exception {
        byte[] bytes = valid().getBytes(StandardCharsets.UTF_8);
        byte[] statement = TestRelease.statementOf(bytes, TestRelease.sign(KEY.getPrivate(), bytes));
        refused("not signed with the app's key", () -> ReleaseStatement.verify(statement, KEY.getPublic()));
    }

    @Test
    public void refusesAMalformedOrUnsignedStatement() throws Exception {
        String payload = Hex.encode(valid().getBytes(StandardCharsets.UTF_8));
        for (String text : new String[] { "not json", "{}", "{\"payload\":\"" + payload + "\"}", "{\"payload\":\"zz\",\"signature\":\"00\"}", "{\"payload\":\"0\",\"signature\":\"00\"}" }) {
            refused("its statement", () -> ReleaseStatement.verify(text.getBytes(StandardCharsets.UTF_8), KEY.getPublic()));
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
            refused("its", () -> ReleaseStatement.verify(release.statement, KEY.getPublic()));
        }
    }
}
