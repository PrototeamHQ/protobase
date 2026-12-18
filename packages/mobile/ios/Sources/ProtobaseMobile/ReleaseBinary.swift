/**
 * This binary: its app id and its native fingerprint, from the app's bundle and capacitor.config.json, beyond page
 * script and a live update. It takes a release only for itself.
 */
struct ReleaseBinary {
    let appId: String
    let fingerprint: String

    /** Refuses a release for another app or fingerprint. */
    func accept(_ statement: ReleaseStatement) throws {
        if statement.appId != appId { throw BundleRefused("it is a release of another app") }
        if statement.fingerprint != fingerprint { throw BundleRefused("it is a release for another binary") }
    }
}
