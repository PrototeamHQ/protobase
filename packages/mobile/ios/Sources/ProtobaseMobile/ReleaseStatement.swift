import Foundation

/**
 * A release's UTF-8 JSON binding and detached signature (see mobile-release-address.ts in @protobase/schema).
 * Its bundle folder is named by the first 16 hex digits of SHA-256 of the statement bytes, which are verified
 * with the pinned key before they are parsed.
 */
struct ReleaseStatement {
    static let file = "release.json"
    static let signatureFile = "release.json.sig"
    static let signatureHeader = "Protobase-Release-Signature"
    static let maxBytes = 1024 * 1024
    private static let context = Data("protobase-mobile-release\n".utf8)
    private static let keys: Set<String> = ["manifest", "order", "appId", "fingerprint"]

    let id: String
    let bytes: Data
    let signature: String
    let manifest: ReleaseManifest
    let order: Int64
    let appId: String
    let fingerprint: String

    /** Reads and verifies both metadata files of a stored release against its folder id. */
    static func read(_ dir: String, bundleId: String, key: ReleaseKey) throws -> ReleaseStatement {
        let bytes = try LocalFile.read(dir + "/" + file, limit: maxBytes, "its statement")
        let signature = try LocalFile.read(dir + "/" + signatureFile, limit: key.signatureHexLength, "its statement's signature")
        if idOf(bytes) != bundleId { throw BundleRefused("its id does not name its statement") }
        return try verify(bytes, signature: String(decoding: signature, as: UTF8.self), key: key)
    }

    /** The statement holds when the detached signature checks against its exact bytes. */
    static func verify(_ file: Data, signature: String?, key: ReleaseKey) throws -> ReleaseStatement {
        if file.count > maxBytes { throw BundleRefused("its statement is too large") }
        guard let signature else { throw BundleRefused("its statement has no \(signatureHeader) header") }
        guard Hex.isHex(signature, count: key.signatureHexLength) else { throw BundleRefused("its statement's signature is malformed") }
        let decoded = try Hex.decode(signature, "its statement's signature")
        if !key.signed(context + file, decoded) { throw BundleRefused("its statement is not signed with the app's key") }
        guard let fields = Json.parse(file) as? [String: Any] else { throw BundleRefused("its statement says nothing it can read") }
        return try parse(fields, bytes: file, signature: signature)
    }

    private static func idOf(_ bytes: Data) -> String {
        String(Sha256.of(bytes).prefix(16))
    }

    private static func parse(_ payload: [String: Any], bytes: Data, signature: String) throws -> ReleaseStatement {
        if Set(payload.keys) != keys { throw BundleRefused("its statement does not say exactly what binds it") }
        guard let entries = payload["manifest"] as? [Any] else { throw BundleRefused("its statement names no manifest") }
        guard let order = Json.integer(payload["order"]), order > 0, order <= ReleaseOrder.max else { throw BundleRefused("its statement names no order") }
        guard let appId = payload["appId"] as? String, !appId.isEmpty else { throw BundleRefused("its statement names no app") }
        guard let fingerprint = payload["fingerprint"] as? String, Hex.isHex(fingerprint, count: 16) else { throw BundleRefused("its statement names no fingerprint") }
        let manifest = try ReleaseManifest.of(entries)
        return ReleaseStatement(id: idOf(bytes), bytes: bytes, signature: signature, manifest: manifest, order: order, appId: appId, fingerprint: fingerprint)
    }
}
