package net.protobase.mobile;

import static net.protobase.mobile.Refusals.refused;
import static org.junit.Assert.assertEquals;

import org.junit.Test;

public class ReleaseOrderTest {

    @Test
    public void takesANextBundleAboveTheRunningOneAndNotBelowTheHighestDownloaded() throws Exception {
        ReleaseOrder.acceptNext(6, ReleaseOrder.NONE, 6);
        ReleaseOrder.acceptNext(6, 5, 6);
        // Downloading A then B, A is no longer taken.
        refused("older than a release the app downloaded", () -> ReleaseOrder.acceptNext(5, ReleaseOrder.NONE, 6));
        // Another bundle of the running one's order, or below it.
        refused("not newer than the bundle the app runs", () -> ReleaseOrder.acceptNext(5, 5, 5));
        refused("not newer than the bundle the app runs", () -> ReleaseOrder.acceptNext(5, 6, 5));
    }

    @Test
    public void downloadsOnlyAboveTheBuiltInFilesAndNotBelowTheHighestDownloaded() throws Exception {
        ReleaseOrder.acceptDownload(6, 5, ReleaseOrder.NONE);
        // The release the app downloaded last, downloaded again.
        ReleaseOrder.acceptDownload(6, 5, 6);
        refused("not newer than the app's built-in files", () -> ReleaseOrder.acceptDownload(4, 5, ReleaseOrder.NONE));
        refused("not newer than the app's built-in files", () -> ReleaseOrder.acceptDownload(5, 5, ReleaseOrder.NONE));
        refused("older than a release the app downloaded", () -> ReleaseOrder.acceptDownload(6, 5, 7));
    }

    @Test
    public void readsTheBuiltInOrderOnlyAsTheCliWritesIt() {
        assertEquals(1_800_000_000_000L, ReleaseOrder.parseBuiltIn("1800000000000"));
        for (String text : new String[] { null, "", "0", "-5", " 5", "5,0", "[5]", "9999999999999999999" }) {
            // Never a floor of 0.
            assertEquals(text, -1, ReleaseOrder.parseBuiltIn(text));
        }
    }

    @Test
    public void readsTheHighestOrderItKeptAndRefusesOneItCannotRead() throws Exception {
        assertEquals(ReleaseOrder.NONE, ReleaseOrder.parseHighest(null));
        assertEquals(1_800_000_000_000L, ReleaseOrder.parseHighest("1800000000000"));
        refused("cannot be read", () -> ReleaseOrder.parseHighest("1800000000000,0"));
    }
}
