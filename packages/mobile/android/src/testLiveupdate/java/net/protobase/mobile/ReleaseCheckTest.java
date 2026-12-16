package net.protobase.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.security.KeyPair;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;

/** The page's release check through native: the id of the statement the base serves, or none. */
public class ReleaseCheckTest {

    private static final KeyPair KEY = TestRelease.newKey();

    private ReleaseServer server;

    @Before
    public void start() throws Exception {
        server = new ReleaseServer();
    }

    @After
    public void stop() throws Exception {
        server.close();
    }

    @Test
    public void namesTheReleaseTheBaseServesByTheHashOfItsStatement() {
        TestRelease release = TestRelease.of(KEY, new long[] { 6, 0 }, TestRelease.files("index.html", "<p>"));
        server.serve(release);
        assertEquals(release.bundleId, ReleaseCheck.currentId(server.base()));
        assertEquals(1, server.targets.size());
        assertTrue(server.targets.get(0), server.targets.get(0).matches("/release\\.json\\?t=[0-9]+"));
        // Not checked here: an unsigned statement, or bytes that are no statement, are named all the same.
        server.files.put(ReleaseStatement.FILE, "not a statement".getBytes());
        assertEquals(ReleaseStatement.idOf("not a statement".getBytes()), ReleaseCheck.currentId(server.base()));
    }

    @Test
    public void followsARedirectWithinTheBase() {
        TestRelease release = TestRelease.of(KEY, new long[] { 6, 0 }, TestRelease.files("index.html", "<p>"));
        server.files.put("moved.json", release.statement);
        server.redirects.put(ReleaseStatement.FILE, "/moved.json");
        assertEquals(release.bundleId, ReleaseCheck.currentId(server.base()));
        server.redirects.put(ReleaseStatement.FILE, "https://elsewhere.example/release.json");
        assertNull(ReleaseCheck.currentId(server.base()));
    }

    @Test
    public void namesNoneForA404() {
        assertNull(ReleaseCheck.currentId(server.base()));
        assertEquals(1, server.asked.size());
    }

    @Test
    public void namesNoneForAnEmptyBodyOrOneOverOneMebibyte() {
        server.files.put(ReleaseStatement.FILE, new byte[0]);
        assertNull(ReleaseCheck.currentId(server.base()));
        server.files.put(ReleaseStatement.FILE, new byte[ReleaseStatement.MAX_BYTES + 1]);
        assertNull(ReleaseCheck.currentId(server.base()));
        server.files.put(ReleaseStatement.FILE, new byte[ReleaseStatement.MAX_BYTES]);
        assertEquals(ReleaseStatement.idOf(new byte[ReleaseStatement.MAX_BYTES]), ReleaseCheck.currentId(server.base()));
    }

    @Test
    public void namesNoneWithoutABaseOrANetwork() throws Exception {
        assertNull(ReleaseCheck.currentId(null));
        assertNull(ReleaseCheck.currentId(""));
        String base = server.base();
        server.close();
        assertNull(ReleaseCheck.currentId(base));
    }
}
