import Foundation

/** Release orders: when a release was built, in ms. Kept as text such as `1800000000000`. */
enum ReleaseOrder {
    /** No order: below every release, the highest order downloaded before the app downloaded any. */
    static let none: Int64 = 0

    /** The highest order the guard takes, the most that fits the 18 digits it keeps the highest order downloaded in. */
    static let max: Int64 = 999_999_999_999_999_999

    // An order the CLI or the guard writes: up to 18 digits, so it never overflows an Int64.
    private static let text = try! NSRegularExpression(pattern: "^[0-9]{1,18}$")

    /**
     * Refuses to download a release of order `order` unless it is above the app's built-in files, `builtIn`, and not
     * below the highest order the app downloaded, `highest`.
     */
    static func acceptDownload(_ order: Int64, builtIn: Int64, highest: Int64) throws {
        if order <= builtIn { throw BundleRefused("it is not newer than the app's built-in files") }
        if order < highest { throw BundleRefused("it is older than a release the app downloaded") }
    }

    /**
     * Refuses a bundle of order `next` as the next bundle unless it is above the running one's, `current`, and the
     * built-in files', `builtIn`, and not below the highest order the app downloaded, `highest`.
     */
    static func acceptNext(_ next: Int64, current: Int64, builtIn: Int64, highest: Int64) throws {
        if next <= current { throw BundleRefused("it is not newer than the bundle the app runs") }
        if next <= builtIn { throw BundleRefused("it is not newer than the app's built-in files") }
        if next < highest { throw BundleRefused("it is older than a release the app downloaded") }
    }

    /** The order `text` holds, or nil when it is no order's text. */
    static func parse(_ text: String) -> Int64? {
        guard self.text.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)) != nil else { return nil }
        return Int64(text)
    }

    /**
     * The order the CLI wrote, `plugins.LiveUpdate.builtInOrder`, or nil when it is missing, malformed or no order above
     * none, so the guard never runs with a floor of 0.
     */
    static func parseBuiltIn(_ text: String?) -> Int64? {
        guard let text, let order = parse(text), order > none else { return nil }
        return order
    }
}
