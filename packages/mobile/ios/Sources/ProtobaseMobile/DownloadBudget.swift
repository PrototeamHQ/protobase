import Foundation

/** A few downloads per run of the app, so a loop cannot drain the data plan; a reload of the page keeps the count. */
final class DownloadBudget {
    static let shared = DownloadBudget(limit: 3)
    /** The checks, each a fetch of the statement: one every 15 minutes for two days of use, besides those on coming back to the foreground. */
    static let checks = DownloadBudget(limit: 200)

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
