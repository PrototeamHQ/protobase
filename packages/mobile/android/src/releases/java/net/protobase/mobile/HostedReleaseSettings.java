package net.protobase.mobile;

/**
 * What a host app's binary takes Protobase's shell release by: the site that serves it, such as
 * `https://protobase-shell.pages.dev`, https or, in a debuggable build, http to the device itself, and the public key
 * of the key that signs it, as base64 SPKI DER with or without PEM's lines. The order of the binary's own shell comes
 * from its `protobase.shell.json`.
 */
public final class HostedReleaseSettings {

    public final String site;
    public final String publicKey;

    /** The settings of the site at `site`, a bare origin and path; a trailing slash is dropped. */
    public HostedReleaseSettings(String site, String publicKey) {
        String trimmed = site == null ? "" : site;
        while (trimmed.endsWith("/")) trimmed = trimmed.substring(0, trimmed.length() - 1);
        this.site = trimmed;
        this.publicKey = publicKey;
    }
}
