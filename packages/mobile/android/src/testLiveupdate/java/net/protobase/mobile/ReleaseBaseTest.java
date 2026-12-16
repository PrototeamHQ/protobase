package net.protobase.mobile;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class ReleaseBaseTest {

    private static final String[] LOOPBACK = {
        "http://localhost:4000/api/mobile",
        "http://127.0.0.1/api/mobile",
        "http://[::1]/api/mobile",
    };

    @Test
    public void takesHttpsInEveryBuild() {
        for (boolean debuggable : new boolean[] { false, true }) {
            assertTrue(ReleaseBase.isAllowed("https://shop.example.com/api/mobile", debuggable));
            assertTrue(ReleaseBase.isAllowed("https://protobase-shell.pages.dev", debuggable));
        }
    }

    @Test
    public void takesHttpToTheDeviceInADebuggableBuild() {
        for (String base : LOOPBACK) assertTrue(base, ReleaseBase.isAllowed(base, true));
    }

    @Test
    public void refusesHttpToTheDeviceInAReleaseBuild() {
        for (String base : LOOPBACK) assertFalse(base, ReleaseBase.isAllowed(base, false));
    }

    @Test
    public void refusesHttpToAnyOtherHostInEveryBuild() {
        for (boolean debuggable : new boolean[] { false, true }) {
            assertFalse(ReleaseBase.isAllowed("http://10.0.2.2:4000/api/mobile", debuggable));
            assertFalse(ReleaseBase.isAllowed("http://shop.example.com/api/mobile", debuggable));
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
