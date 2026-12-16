/**
 * What a host app's binary takes Protobase's shell release by: the release base that serves it, such as
 * `https://protobase-shell.pages.dev`, https or http to the device itself, and the public key of the key that signs
 * it. The order of the binary's own shell comes from its `protobase.shell.json`.
 */
public struct HostedReleaseSettings {
    public var base: String
    public var publicKey: String

    /** The settings of the release base `base`, a bare origin and path, without a trailing slash. */
    public init(base: String, publicKey: String) {
        var base = base
        while base.hasSuffix("/") { base.removeLast() }
        self.base = base
        self.publicKey = publicKey
    }
}
