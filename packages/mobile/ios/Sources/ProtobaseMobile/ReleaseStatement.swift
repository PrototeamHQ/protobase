import Foundation

/**
 * A release's statement, `<base>/release.json` (`releaseStatementFile` in @protobase/schema): `{ payload, signature }`,
 * signed with the app's key. The payload holds the release's manifest and binds it to its order, the app and the
 * binary's native fingerprint. The release's id, which names its bundle folder, is the first 16 hex of the sha256 of
 * the statement's bytes. Only bytes the signature covers are parsed for what they say.
 */
struct ReleaseStatement {
    static let file = "release.json"
    static let maxBytes = 1024 * 1024
    private static let context = Data("protobase-mobile-release\n".utf8)
    private static let keys: Set<String> = ["manifest", "order", "appId", "fingerprint"]

    let id: String
    let bytes: Data
    let manifest: ReleaseManifest
    let order: Int64
    let appId: String
    let fingerprint: String

    /** The statement `file` of the bundle `bundleId`, when it is the one that id names and `key` signed what it says. */
    static func verify(_ file: Data, bundleId: String, key: ReleaseKey) throws -> ReleaseStatement {
        if Sha256.of(file).prefix(16) != bundleId { throw BundleRefused("its id does not name its statement") }
        return try verify(file, key: key)
    }

    /** The statement `file` holds, when `key` signed what it says. */
    static func verify(_ file: Data, key: ReleaseKey) throws -> ReleaseStatement {
        if file.count > maxBytes { throw BundleRefused("its statement is too large") }
        guard let outer = Json.parse(file) as? [String: Any], let payloadHex = outer["payload"] as? String, let signatureHex = outer["signature"] as? String else {
            throw BundleRefused("its statement is malformed")
        }
        let payload = try Hex.decode(payloadHex, "its statement's payload")
        let signature = try Hex.decode(signatureHex, "its statement's signature")
        if !key.signed(context + payload, signature) { throw BundleRefused("its statement is not signed with the app's key") }
        guard let fields = Json.parse(payload) as? [String: Any] else { throw BundleRefused("its statement says nothing it can read") }
        return try parse(fields, id: String(Sha256.of(file).prefix(16)), bytes: file)
    }

    private static func parse(_ payload: [String: Any], id: String, bytes: Data) throws -> ReleaseStatement {
        if Set(payload.keys) != keys { throw BundleRefused("its statement does not say exactly what binds it") }
        guard let entries = payload["manifest"] as? [Any] else { throw BundleRefused("its statement names no manifest") }
        guard let order = Json.integer(payload["order"]), order > 0, order <= ReleaseOrder.max else { throw BundleRefused("its statement names no order") }
        guard let appId = payload["appId"] as? String, !appId.isEmpty else { throw BundleRefused("its statement names no app") }
        guard let fingerprint = payload["fingerprint"] as? String, Hex.isHex(fingerprint, count: 16) else { throw BundleRefused("its statement names no fingerprint") }
        let manifest = try ReleaseManifest.of(entries)
        return ReleaseStatement(id: id, bytes: bytes, manifest: manifest, order: order, appId: appId, fingerprint: fingerprint)
    }
}
