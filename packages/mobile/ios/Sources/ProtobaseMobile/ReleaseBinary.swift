/**
 * This binary: its app id and, for a Protobase app's own releases, its native fingerprint and the Protobase version of
 * its shell, from the app's bundle and capacitor.config.json, beyond page script and a live update. It takes a release
 * only for itself. A host app's binary pins neither, as the shell release it takes runs on every binary of the app.
 */
struct ReleaseBinary {
    let appId: String
    let fingerprint: String?
    let shellVersion: String?

    /**
     * Refuses a release for another app or, where this binary pins them, for another fingerprint or of a server whose
     * API this shell does not work with: the same major, and below 1.0 the same minor, as the server's
     * `shellUpdateRequired` says.
     */
    func accept(_ statement: ReleaseStatement) throws {
        if statement.appId != appId { throw BundleRefused("it is a release of another app") }
        if let fingerprint, statement.fingerprint != fingerprint { throw BundleRefused("it is a release for another binary") }
        guard let shellVersion else { return }
        guard let released = statement.shellVersion else { throw BundleRefused("it is a release for another shell version") }
        let own = ReleaseStatement.majorMinor(shellVersion)
        let server = ReleaseStatement.majorMinor(released)
        if own.0 != server.0 || (server.0 == 0 && own.1 != server.1) { throw BundleRefused("it is a release for another shell version") }
    }
}
