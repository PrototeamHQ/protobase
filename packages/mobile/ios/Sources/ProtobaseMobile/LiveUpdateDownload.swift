import Foundation

/**
 * What page script may ask to download: the release the app's own release base serves, by the address of its
 * statement, `releaseBase + "/release.json"`. The guard downloads it itself (LiveUpdateGuard, ReleaseDownload) and
 * answers with its id; a caller's bundle id, checksum, signature and key are ignored.
 */
enum LiveUpdateDownload {
    /** Whether the call asks for the release of `releaseBase`. */
    static func accepts(_ call: [AnyHashable: Any], releaseBase: String) -> Bool {
        call["artifactType"] as? String == "manifest" && call["url"] as? String == releaseBase + "/" + ReleaseStatement.file
    }
}

/** A few downloads per run of the app, so a loop cannot drain the data plan; a reload of the page keeps the count. */
final class DownloadBudget {
    static let shared = DownloadBudget(limit: 3)

    private let lock = NSLock()
    private let limit: Int
    private var used = 0

    init(limit: Int) {
        self.limit = limit
    }

    func take() -> Bool {
        lock.lock()
        defer { lock.unlock() }
        if used >= limit { return false }
        used += 1
        return true
    }
}
