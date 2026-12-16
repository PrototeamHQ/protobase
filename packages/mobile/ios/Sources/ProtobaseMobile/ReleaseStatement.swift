import Foundation

/**
 * A release's statement, `release.json` (`releaseStatementFile` in @protobase/schema): the release's manifest itself,
 * its order and, for an app's own release, the app, `{"payload": "<hex>", "signature": "<hex>"}`. A shell release for
 * host apps names no app, as it runs in every one. It is the only file that says which release a release base serves,
 * and the release's id is the first 16 hex of the sha256 of its bytes.
 *
 * With the app's key pinned, it must be signed with that key, and only bytes the signature covers are parsed for what
 * they say. An app may pin none: its server then serves the statement unsigned, `{"payload": "<hex>"}`, and the guard,
 * which has no key to check a signature with, ignores any; every other check of the release still holds.
 */
struct ReleaseStatement {
    static let file = "release.json"
    static let maxBytes = 1024 * 1024
    private static let context = Data("protobase-mobile-release\n".utf8)
    private static let shellKeys: Set<String> = ["manifest", "order"]
    private static let appKeys: Set<String> = shellKeys.union(["appId"])
    private static let maxOrder = 8

    let manifest: ReleaseManifest
    let order: [Int64]
    /** The app an app's own release is for; nil in a shell release, which runs in every app. */
    let appId: String?

    /** The id of the release whose statement is `file`: the first 16 lowercase hex of the sha256 of its bytes. */
    static func id(of file: Data) -> String {
        String(Sha256.of(file).prefix(16))
    }

    /**
     * The statement `file` holds, when it is the one bundle `bundleId` names and, with a `key`, that key signed what it
     * says; without one, its signature, if any, is not read.
     */
    static func verify(_ file: Data, bundleId: String, key: ReleaseKey?) throws -> ReleaseStatement {
        if file.count > maxBytes { throw BundleRefused("its statement is too large") }
        if id(of: file) != bundleId { throw BundleRefused("its id does not name its statement") }
        guard let outer = Json.parse(file) as? [String: Any], let payloadHex = outer["payload"] as? String else {
            throw BundleRefused("its statement is malformed")
        }
        let payload = try Hex.decode(payloadHex, "its statement's payload")
        if let key {
            guard let signatureHex = outer["signature"] as? String else { throw BundleRefused("its statement is not signed with the app's key") }
            let signature = try Hex.decode(signatureHex, "its statement's signature")
            if !key.signed(context + payload, signature) { throw BundleRefused("its statement is not signed with the app's key") }
        }
        guard let fields = Json.parse(payload) as? [String: Any] else { throw BundleRefused("its statement says nothing it can read") }
        return try parse(fields)
    }

    private static func parse(_ payload: [String: Any]) throws -> ReleaseStatement {
        let names = Set(payload.keys)
        if names != shellKeys && names != appKeys { throw BundleRefused("its statement does not say exactly what binds it") }
        var appId: String?
        if names == appKeys {
            guard let named = payload["appId"] as? String, !named.isEmpty else { throw BundleRefused("its statement names no app") }
            appId = named
        }
        guard let parts = payload["order"] as? [Any], (1...maxOrder).contains(parts.count) else { throw BundleRefused("its statement names no order") }
        let order = parts.map(Json.integer)
        guard order.allSatisfy({ ($0 ?? -1) >= 0 }) else { throw BundleRefused("its statement names no order") }
        let manifest = try ReleaseManifest.parse(entries: payload["manifest"] as Any)
        return ReleaseStatement(manifest: manifest, order: order.map { $0! }, appId: appId)
    }
}
