/**
 * What a host app's binary takes Protobase's shell release by: the site that serves it, such as
 * `https://protobase-shell.pages.dev`, https or http to the device itself, and the public key of the key that signs
 * it. The order of the binary's own shell comes from its `protobase.shell.json`.
 */
public struct HostedReleaseSettings {
    public var site: String
    public var publicKey: String

    /** The settings of the site at `site`, a bare origin and path, without a trailing slash. */
    public init(site: String, publicKey: String) {
        var site = site
        while site.hasSuffix("/") { site.removeLast() }
        self.site = site
        self.publicKey = publicKey
    }
}
