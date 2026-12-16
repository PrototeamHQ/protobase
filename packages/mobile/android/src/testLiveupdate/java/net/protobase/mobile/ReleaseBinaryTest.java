package net.protobase.mobile;

import static net.protobase.mobile.Refusals.refused;

import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import org.junit.Test;

public class ReleaseBinaryTest {

    private static final KeyPair KEY = TestRelease.newKey();

    private static ReleaseStatement statement(String appId) throws Exception {
        TestRelease release = TestRelease.of(KEY, new long[] { 1 }, TestRelease.files(), "[]".getBytes(StandardCharsets.UTF_8), appId);
        return ReleaseStatement.verify(release.statement, release.bundleId, KEY.getPublic());
    }

    @Test
    public void takesAReleaseThatNamesThisApp() throws Exception {
        TestRelease.BINARY.accept(statement(TestRelease.APP_ID));
    }

    @Test
    public void takesAReleaseThatNamesNoAppAsTheShellReleaseForEveryApp() throws Exception {
        TestRelease.BINARY.accept(statement(null));
        new ReleaseBinary("com.example.other").accept(statement(null));
    }

    @Test
    public void refusesAReleaseThatNamesAnotherApp() throws Exception {
        refused("another app", () -> TestRelease.BINARY.accept(statement("com.example.other")));
        refused("another app", () -> TestRelease.BINARY.accept(statement("com.example.sho")));
    }
}
