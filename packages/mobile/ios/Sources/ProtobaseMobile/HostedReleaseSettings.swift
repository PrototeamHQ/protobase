/**
 * What a host's binary takes releases by, as a Protobase app's carries them in `plugins.LiveUpdate`: the origin that
 * serves its release (`<releaseBase>/release.json` and the release's files under it), the release signing key's public
 * key (`mobile.publicKey`), its native fingerprint and the order of the files it ships.
 */
public struct HostedReleaseSettings {
    public var releaseBase: String
    public var publicKey: String
    public var fingerprint: String
    public var builtInOrder: String

    public init(releaseBase: String, publicKey: String, fingerprint: String, builtInOrder: String) {
        self.releaseBase = releaseBase
        self.publicKey = publicKey
        self.fingerprint = fingerprint
        self.builtInOrder = builtInOrder
    }
}
