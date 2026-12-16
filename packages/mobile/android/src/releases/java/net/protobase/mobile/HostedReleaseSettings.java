package net.protobase.mobile;

/**
 * What a host app's binary takes Protobase's shell release by: the release base that serves it (ReleaseBase), such as
 * `https://protobase-shell.pages.dev`, https or, in a debuggable build, http to the device itself, and the public key
 * of the key that signs it, as base64 SPKI DER with or without PEM's lines. The order of the binary's own shell comes
 * from its `protobase.shell.json`.
 */
public final class HostedReleaseSettings {

    public final String base;
    public final String publicKey;

    /** The settings of the release base at `base`, a bare origin and path; trailing slashes are dropped. */
    public HostedReleaseSettings(String base, String publicKey) {
        String trimmed = base == null ? "" : base;
        while (trimmed.endsWith("/")) trimmed = trimmed.substring(0, trimmed.length() - 1);
        this.base = trimmed;
        this.publicKey = publicKey;
    }
}
