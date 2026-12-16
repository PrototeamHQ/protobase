/**
 * This binary: its app id, from the app's bundle, beyond page script and a live update. It takes a release only for
 * itself: one whose statement names another app is refused, and one that names none, a shell release for every app,
 * is taken.
 */
struct ReleaseBinary {
    let appId: String

    /** Refuses a release for another app. */
    func accept(_ statement: ReleaseStatement) throws {
        if let named = statement.appId, named != appId { throw BundleRefused("it is a release of another app") }
    }
}
