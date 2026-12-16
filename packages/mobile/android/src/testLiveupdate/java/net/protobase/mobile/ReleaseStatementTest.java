package net.protobase.mobile;

import static net.protobase.mobile.Refusals.refused;
import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import org.json.JSONObject;
import org.junit.Test;

public class ReleaseStatementTest {

    private static final KeyPair KEY = TestRelease.newKey();
    private static final String SUM = Sha256.of(new byte[0]);
    private static final String MANIFEST_JSON = "[{\"href\":\"index.html\",\"checksum\":\"" + SUM + "\",\"sizeInBytes\":0}]";
    private static final byte[] MANIFEST = MANIFEST_JSON.getBytes(StandardCharsets.UTF_8);

    private static byte[] payload(String json) {
        return json.getBytes(StandardCharsets.UTF_8);
    }

    private static String valid() {
        return "{\"manifest\":" + MANIFEST_JSON + ",\"order\":[5,7],\"appId\":\"com.example.shop\"}";
    }

    // The valid payload with `keys` added at its end.
    private static String withKeys(String keys) {
        String valid = valid();
        return valid.substring(0, valid.length() - 1) + keys + "}";
    }

    @Test
    public void readsWhatTheKeySignedUnderTheIdItNames() throws Exception {
        TestRelease release = TestRelease.signed(KEY, payload(valid()), MANIFEST, TestRelease.files());
        ReleaseStatement statement = ReleaseStatement.verify(release.statement, release.bundleId, KEY.getPublic());
        assertEquals(release.bundleId, statement.id);
        assertEquals(Sha256.of(release.statement).substring(0, 16), ReleaseStatement.idOf(release.statement));
        assertEquals(1, statement.manifest.items.size());
        assertEquals("index.html", statement.manifest.items.get(0).href);
        assertEquals(SUM, statement.manifest.items.get(0).checksum);
        assertArrayEquals(MANIFEST, statement.manifest.bytes());
        assertArrayEquals(new long[] { 5, 7 }, statement.order);
        assertEquals("com.example.shop", statement.appId);
    }

    @Test
    public void refusesAnotherIdThanItsOwn() throws Exception {
        TestRelease release = TestRelease.signed(KEY, payload(valid()), MANIFEST, TestRelease.files());
        refused("its id does not name", () -> ReleaseStatement.verify(release.statement, "0000000000000000", KEY.getPublic()));
    }

    @Test
    public void refusesAReleaseSignedWithAnotherKeyAlthoughItIsConsistent() throws Exception {
        KeyPair other = TestRelease.newKey();
        TestRelease release = TestRelease.signed(other, payload(valid()), MANIFEST, TestRelease.files());
        refused("not signed with the app's key", () -> ReleaseStatement.verify(release.statement, release.bundleId, KEY.getPublic()));
    }

    @Test
    public void refusesAPayloadChangedAfterSigningSuchAsARaisedOrder() throws Exception {
        TestRelease release = TestRelease.signed(KEY, payload(valid()), MANIFEST, TestRelease.files());
        JSONObject outer = new JSONObject(new String(release.statement, StandardCharsets.UTF_8));
        byte[] raised = payload(valid().replace("[5,7]", "[9,9]"));
        byte[] forged = TestRelease.statementOf(raised, Hex.decode(outer.getString("signature"), "signature"));
        TestRelease forgedRelease = TestRelease.withStatement(forged, MANIFEST, TestRelease.files());
        refused("not signed with the app's key", () -> ReleaseStatement.verify(forged, forgedRelease.bundleId, KEY.getPublic()));
    }

    @Test
    public void refusesASignatureOverThePayloadWithoutTheContextLine() throws Exception {
        byte[] bytes = payload(valid());
        byte[] statement = TestRelease.statementOf(bytes, TestRelease.sign(KEY.getPrivate(), bytes));
        TestRelease release = TestRelease.withStatement(statement, MANIFEST, TestRelease.files());
        refused("not signed with the app's key", () -> ReleaseStatement.verify(statement, release.bundleId, KEY.getPublic()));
    }

    @Test
    public void refusesAMalformedStatement() throws Exception {
        for (String text : new String[] { "not json", "{}", "{\"payload\":\"zz\",\"signature\":\"00\"}", "{\"payload\":\"0\",\"signature\":\"00\"}" }) {
            byte[] statement = text.getBytes(StandardCharsets.UTF_8);
            String id = ReleaseStatement.idOf(statement);
            refused("its statement", () -> ReleaseStatement.verify(statement, id, KEY.getPublic()));
        }
    }

    @Test
    public void readsAShellReleaseThatNamesNoApp() throws Exception {
        String text = valid().replace(",\"appId\":\"com.example.shop\"", "");
        TestRelease release = TestRelease.signed(KEY, payload(text), MANIFEST, TestRelease.files());
        ReleaseStatement statement = ReleaseStatement.verify(release.statement, release.bundleId, KEY.getPublic());
        assertArrayEquals(new long[] { 5, 7 }, statement.order);
        assertNull(statement.appId);
    }

    private static void refusedFor(String reason, String... payloads) throws Exception {
        for (String text : payloads) {
            TestRelease release = TestRelease.signed(KEY, payload(text), MANIFEST, TestRelease.files());
            refused(reason, () -> ReleaseStatement.verify(release.statement, release.bundleId, KEY.getPublic()));
        }
    }

    @Test
    public void refusesASignedPayloadThatLacksOrAddsAKeySuchAsAnOldBinding() throws Exception {
        String shell = valid().replace(",\"appId\":\"com.example.shop\"", "");
        refusedFor("does not say exactly what binds it",
            valid().replace(",\"order\":[5,7]", ""),
            shell.replace(",\"order\":[5,7]", ""),
            valid().replace("{\"manifest\":" + MANIFEST_JSON + ",", "{"),
            withKeys(",\"extra\":1"),
            withKeys(",\"fingerprint\":\"0123456789abcdef\""),
            withKeys(",\"shellVersion\":\"0.14.2\""),
            withKeys(",\"fingerprint\":\"0123456789abcdef\",\"shellVersion\":\"0.14.2\""),
            shell.substring(0, shell.length() - 1) + ",\"fingerprint\":\"0123456789abcdef\",\"shellVersion\":\"0.14.2\"}",
            valid().replace(",\"appId\":\"com.example.shop\"", ",\"fingerprint\":\"0123456789abcdef\""));
    }

    @Test
    public void refusesASignedPayloadThatGetsAKeyWrong() throws Exception {
        refusedFor("its statement names no app", valid().replace("\"com.example.shop\"", "null"), valid().replace("\"com.example.shop\"", "5"), valid().replace("\"com.example.shop\"", "\"\""));
        refusedFor("its statement names no manifest", valid().replace(MANIFEST_JSON, "\"" + Sha256.of(MANIFEST) + "\""), valid().replace(MANIFEST_JSON, "{}"));
        refusedFor("its manifest is malformed", valid().replace(MANIFEST_JSON, "[1]"));
        refusedFor("its manifest names a file outside its folder", valid().replace("\"index.html\"", "\"../index.html\""), valid().replace("\"index.html\"", "\"" + ReleaseStatement.FILE + "\""));
        refusedFor("its manifest names no checksum", valid().replace(SUM, SUM.toUpperCase()), valid().replace(SUM, "00"));
        refusedFor("its statement names no order",
            valid().replace("[5,7]", "[]"),
            valid().replace("[5,7]", "[5,-1]"),
            valid().replace("[5,7]", "[5,1.5]"),
            valid().replace("[5,7]", "[\"5\"]"),
            valid().replace("[5,7]", "[1,2,3,4,5,6,7,8,9]"));
        refusedFor("its statement says nothing it can read", "not json");
    }

    @Test
    public void withoutAKeyTakesAnUnsignedStatement() throws Exception {
        byte[] statement = TestRelease.unsignedStatementOf(payload(valid()));
        ReleaseStatement read = ReleaseStatement.verify(statement, ReleaseStatement.idOf(statement), null);
        assertEquals("com.example.shop", read.appId);
        assertArrayEquals(new long[] { 5, 7 }, read.order);
        assertEquals(1, read.manifest.items.size());
        refused("its id does not name", () -> ReleaseStatement.verify(statement, "0000000000000000", null));
    }

    @Test
    public void withAKeyRefusesAnUnsignedStatement() throws Exception {
        byte[] statement = TestRelease.unsignedStatementOf(payload(valid()));
        refused("not signed with the app's key", () -> ReleaseStatement.verify(statement, ReleaseStatement.idOf(statement), KEY.getPublic()));
    }

    @Test
    public void withoutAKeyIgnoresAnySignature() throws Exception {
        byte[] bytes = payload(valid());
        byte[][] statements = {
            TestRelease.signed(KEY, bytes, MANIFEST, TestRelease.files()).statement,
            TestRelease.signed(TestRelease.newKey(), bytes, MANIFEST, TestRelease.files()).statement,
            ("{\"payload\":\"" + Hex.encode(bytes) + "\",\"signature\":\"not hex\"}").getBytes(StandardCharsets.UTF_8),
            ("{\"payload\":\"" + Hex.encode(bytes) + "\",\"signature\":5}").getBytes(StandardCharsets.UTF_8),
        };
        for (byte[] statement : statements) assertArrayEquals(new long[] { 5, 7 }, ReleaseStatement.verify(statement, ReleaseStatement.idOf(statement), null).order);
    }

    @Test
    public void withoutAKeyStillRefusesAPayloadOfTheWrongShape() throws Exception {
        String[] payloads = { withKeys(",\"fingerprint\":\"0123456789abcdef\""), valid().replace("[5,7]", "[]"), valid().replace("\"com.example.shop\"", "\"\""), valid().replace("\"index.html\"", "\"../index.html\"") };
        for (String text : payloads) {
            byte[] statement = TestRelease.unsignedStatementOf(payload(text));
            refused("its ", () -> ReleaseStatement.verify(statement, ReleaseStatement.idOf(statement), null));
        }
        byte[] malformed = "{\"signature\":\"00\"}".getBytes(StandardCharsets.UTF_8);
        refused("its statement is malformed", () -> ReleaseStatement.verify(malformed, ReleaseStatement.idOf(malformed), null));
    }

    @Test
    public void refusesAStatementOverOneMebibyte() throws Exception {
        byte[] statement = new byte[ReleaseStatement.MAX_BYTES + 1];
        refused("its statement is too large", () -> ReleaseStatement.verify(statement, ReleaseStatement.idOf(statement), KEY.getPublic()));
    }
}
