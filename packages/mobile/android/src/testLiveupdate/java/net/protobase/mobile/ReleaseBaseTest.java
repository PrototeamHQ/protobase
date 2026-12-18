package net.protobase.mobile;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class ReleaseBaseTest {

    private static final String[] LOOPBACK = {
        "http://localhost:3000",
        "http://127.0.0.1",
        "http://[::1]",
    };

    @Test
    public void takesHttpsInEveryBuild() {
        assertTrue(ReleaseBase.isAllowed("https://shop.example.com", false));
        assertTrue(ReleaseBase.isAllowed("https://shop.example.com", true));
    }

    @Test
    public void takesHttpToTheDeviceInADebuggableBuild() {
        for (String url : LOOPBACK) assertTrue(url, ReleaseBase.isAllowed(url, true));
    }

    @Test
    public void refusesHttpToTheDeviceInAReleaseBuild() {
        for (String url : LOOPBACK) assertFalse(url, ReleaseBase.isAllowed(url, false));
    }

    @Test
    public void refusesHttpToAnyOtherHostInEveryBuild() {
        for (boolean debuggable : new boolean[] { false, true }) {
            assertFalse(ReleaseBase.isAllowed("http://10.0.2.2:3000", debuggable));
            assertFalse(ReleaseBase.isAllowed("http://shop.example.com", debuggable));
        }
    }

    @Test
    public void refusesMoreThanAnOriginAndPath() {
        assertFalse(ReleaseBase.isAllowed(null, true));
        assertFalse(ReleaseBase.isAllowed("https://user@shop.example.com/r", true));
        assertFalse(ReleaseBase.isAllowed("https://shop.example.com/r?x=1", true));
        assertFalse(ReleaseBase.isAllowed("https://shop.example.com/r#x", true));
        assertFalse(ReleaseBase.isAllowed("https:///r", true));
        assertFalse(ReleaseBase.isAllowed("https://shop example/r", true));
    }
}
