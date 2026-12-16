package net.protobase.mobile;

import java.io.File;

/** What a host's check for a release did. */
public final class HostedCheck {

    public enum Kind {
        /** The release base named no new release, or gave no answer. */
        UNCHANGED,
        /** A new release is downloaded, checked and set next, in `folder`: the host swaps it in when it likes. */
        READY,
        /** The release the release base named was refused, and `reason` says why. */
        REFUSED,
        /** The release could not be downloaded. */
        FAILED,
    }

    public final Kind kind;
    public final File folder;
    public final String reason;

    private HostedCheck(Kind kind, File folder, String reason) {
        this.kind = kind;
        this.folder = folder;
        this.reason = reason;
    }

    static final HostedCheck UNCHANGED = new HostedCheck(Kind.UNCHANGED, null, null);
    static final HostedCheck FAILED = new HostedCheck(Kind.FAILED, null, null);

    static HostedCheck ready(File folder) {
        return new HostedCheck(Kind.READY, folder, null);
    }

    static HostedCheck refused(String reason) {
        return new HostedCheck(Kind.REFUSED, null, reason);
    }
}
