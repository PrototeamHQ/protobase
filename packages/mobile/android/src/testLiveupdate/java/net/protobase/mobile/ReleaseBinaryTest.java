package net.protobase.mobile;

import static net.protobase.mobile.Refusals.refused;

import java.security.KeyPair;
import org.junit.Test;

public class ReleaseBinaryTest {

    private static final KeyPair KEY = TestRelease.newKey();

    private static ReleaseStatement statement(String appId, String fingerprint) throws Exception {
        TestRelease release = TestRelease.of(KEY, 1, TestRelease.files(), "[]", appId, fingerprint);
        return ReleaseStatement.verify(release.statement, release.signature, KEY.getPublic());
    }

    @Test
    public void takesAReleaseForThisAppAndBinary() throws Exception {
        TestRelease.BINARY.accept(statement(TestRelease.APP_ID, TestRelease.FINGERPRINT));
    }

    @Test
    public void refusesAReleaseForAnotherAppOrBinary() throws Exception {
        refused("another app", () -> TestRelease.BINARY.accept(statement("com.example.other", TestRelease.FINGERPRINT)));
        refused("another binary", () -> TestRelease.BINARY.accept(statement(TestRelease.APP_ID, "fedcba9876543210")));
    }
}
