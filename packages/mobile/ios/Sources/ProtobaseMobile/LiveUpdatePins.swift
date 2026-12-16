import Foundation

/**
 * What the guard takes a release by, whichever target swaps it in: read from `plugins.LiveUpdate` once its load check
 * passed, or from a host's settings (HostedReleaseSettings).
 */
struct LiveUpdatePins {
    /** Where the binary takes releases from (ReleaseFetch). */
    let releaseBase: String
    /** The key releases must be signed with, or nil when the app takes them unsigned. */
    let key: ReleaseKey?
    let binary: ReleaseBinary
    let builtInOrder: [Int64]

    /** The pins of a Protobase app's binary, or why the guard refuses to load without them. */
    static func make(_ settings: LiveUpdateSettings, appId: String?) -> Result<LiveUpdatePins, LoadRefusal> {
        if !settings.autoBlockRolledBackBundles { return .failure(LoadRefusal("plugins.LiveUpdate.autoBlockRolledBackBundles must be true in a Protobase app")) }
        return make(releaseBase: settings.releaseBase, publicKey: settings.publicKey, builtInOrder: settings.builtInOrder, appId: appId)
    }

    /**
     * The pins, whichever target swaps releases in, or why there are none. Without `publicKey` the binary takes its
     * releases unsigned; one that is given must be an RSA public key.
     */
    static func make(releaseBase: String?, publicKey: String?, builtInOrder: String?, appId: String?) -> Result<LiveUpdatePins, LoadRefusal> {
        guard let builtInOrder = ReleaseOrder.parseBuiltIn(builtInOrder) else {
            return .failure(LoadRefusal("plugins.LiveUpdate needs the order of the binary's own files, builtInOrder, in a Protobase app: run protobase mobile again"))
        }
        guard let releaseBase, ReleaseBase.isAllowed(releaseBase) else {
            return .failure(LoadRefusal("plugins.LiveUpdate.releaseBase must be an https URL, or http to the device itself, in a Protobase app"))
        }
        var key: ReleaseKey?
        if let publicKey {
            guard let parsed = ReleaseKey.parse(publicKey) else { return .failure(LoadRefusal("plugins.LiveUpdate.publicKey must be an RSA public key in a Protobase app")) }
            key = parsed
        }
        guard let appId, !appId.isEmpty else { return .failure(LoadRefusal("LiveUpdate needs the app's bundle identifier")) }
        return .success(LiveUpdatePins(releaseBase: releaseBase, key: key, binary: ReleaseBinary(appId: appId), builtInOrder: builtInOrder))
    }
}

/** Why the guard refuses to load the live updater. */
public struct LoadRefusal: Error {
    public let reason: String

    init(_ reason: String) {
        self.reason = reason
    }
}
