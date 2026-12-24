import Foundation
import Security
@testable import ProtobaseMobile

/** A signing key made for a test, with its public key as the CLI pins it: PEM of the SPKI DER. */
struct TestKey {
    let privateKey: SecKey
    let pem: String

    static func rsa() -> TestKey {
        let attributes: [CFString: Any] = [kSecAttrKeyType: kSecAttrKeyTypeRSA, kSecAttrKeySizeInBits: 2048]
        let key = SecKeyCreateRandomKey(attributes as CFDictionary, nil)!
        let pkcs1 = SecKeyCopyExternalRepresentation(SecKeyCopyPublicKey(key)!, nil)! as Data
        let rsaAlgorithm = TestDer.sequence(TestDer.element(0x06, [0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01]) + TestDer.element(0x05, []))
        return TestKey(privateKey: key, pem: TestDer.pem(TestDer.sequence(rsaAlgorithm + TestDer.element(0x03, [0] + [UInt8](pkcs1)))))
    }

    /** A P-256 public key as SPKI PEM, which the guard must refuse. */
    static func ecPem() -> String {
        let attributes: [CFString: Any] = [kSecAttrKeyType: kSecAttrKeyTypeECSECPrimeRandom, kSecAttrKeySizeInBits: 256]
        let key = SecKeyCreateRandomKey(attributes as CFDictionary, nil)!
        let point = SecKeyCopyExternalRepresentation(SecKeyCopyPublicKey(key)!, nil)! as Data
        let ecAlgorithm = TestDer.sequence(TestDer.element(0x06, [0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01]) + TestDer.element(0x06, [0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07]))
        return TestDer.pem(TestDer.sequence(ecAlgorithm + TestDer.element(0x03, [0] + [UInt8](point))))
    }

    var spki: Data { ReleaseKey.parse(pem)!.spki }

    /** SHA256withRSA, as the server's `sign('sha256', …)`. */
    func sign(_ message: Data) -> Data {
        SecKeyCreateSignature(privateKey, .rsaSignatureMessagePKCS1v15SHA256, message as CFData, nil)! as Data
    }
}

enum TestDer {
    static func element(_ tag: UInt8, _ contents: [UInt8]) -> [UInt8] {
        let count = contents.count
        if count < 0x80 { return [tag, UInt8(count)] + contents }
        if count < 0x100 { return [tag, 0x81, UInt8(count)] + contents }
        return [tag, 0x82, UInt8(count >> 8), UInt8(count & 0xff)] + contents
    }

    static func sequence(_ contents: [UInt8]) -> [UInt8] {
        element(0x30, contents)
    }

    static func pem(_ der: [UInt8]) -> String {
        "-----BEGIN PUBLIC KEY-----\n" + Data(der).base64EncodedString(options: [.lineLength64Characters, .endLineWithLineFeed]) + "\n-----END PUBLIC KEY-----\n"
    }
}

/** A release as `protobase build` composes it (packages/server/src/mobile-release): its id and every file it serves. */
struct TestRelease {
    static let appId = "net.protobase.test"
    static let fingerprint = "0123456789abcdef"

    let bundleId: String
    var served: [String: Data]

    var statement: Data { served[ReleaseStatement.file]! }
    var signature: String { String(decoding: served[ReleaseStatement.signatureFile]!, as: UTF8.self) }

    /**
     * The release of `files` signed with `key`; `manifest` and `payload` stand in for what the build would write, and
     * `signer` signs in place of `key`.
     */
    static func make(
        _ files: [String: Data], order: Int64, key: TestKey, appId: String = appId, fingerprint: String = fingerprint,
        manifest: [[String: Any]]? = nil, payload: ((Data) -> Data)? = nil, signer: TestKey? = nil
    ) -> TestRelease {
        let fields: [String: Any] = ["manifest": manifest ?? manifestOf(files), "order": order, "appId": appId, "fingerprint": fingerprint]
        let signed = try! JSONSerialization.data(withJSONObject: fields, options: [.prettyPrinted, .sortedKeys])
        // `payload` changes the body while keeping the original signature.
        let statement = payload?(signed) ?? signed
        var served = files
        served[ReleaseStatement.file] = statement
        served[ReleaseStatement.signatureFile] = bytes(signatureOf(signed, key: signer ?? key))
        return TestRelease(bundleId: idOf(statement), served: served)
    }

    static func signatureOf(_ body: Data, key: TestKey) -> String {
        Hex.encode(key.sign(Data("protobase-mobile-release\n".utf8) + body))
    }

    static func idOf(_ statement: Data) -> String {
        String(Sha256.of(statement).prefix(16))
    }

    static func manifestOf(_ files: [String: Data]) -> [[String: Any]] {
        files.keys.sorted().map { ["href": $0, "checksum": Sha256.of(files[$0]!), "sizeInBytes": files[$0]!.count] }
    }
}

/** Serves a release from memory as the app's origin would, its statement and files by href, recording every request. */
final class FakeSource: ReleaseSource {
    var files: [String: Data] = [:]
    var signature: String?
    private(set) var requests: [String] = []

    func serve(_ release: TestRelease) {
        files = release.served
        signature = release.signature
    }

    func fetch(href: String, limit: Int64, into sink: @escaping (Data) throws -> Void) throws -> String? {
        requests.append(href)
        guard let data = files[href] else { throw BundleRefused("the server answered 404 for \(href)") }
        if Int64(data.count) > limit { throw BundleRefused("its \(href) is larger than \(limit) bytes") }
        // In small chunks, as a network would hand them over.
        var at = 0
        while at < data.count {
            let end = min(at + 7, data.count)
            try sink(data.subdata(in: at..<end))
            at = end
        }
        return href == ReleaseStatement.file ? signature : nil
    }

    func clearRequests() {
        requests = []
    }
}

/** An app's folders and user defaults for one test, removed with it. */
final class TestApp {
    let root = NSTemporaryDirectory() + "live-update-" + UUID().uuidString
    let defaults: UserDefaults
    private let suite = "live-update-tests-" + UUID().uuidString
    let source = FakeSource()
    let budget = DownloadBudget(limit: 3)
    let key: TestKey
    var currentPath: String?
    var nextPath: String?
    var builtInOrder = "1000"

    var bundles: String { root + "/Library/NoCloud/ionic_built_snapshots" }
    var downloads: String { root + "/Library/NoCloud/protobase_live_update_downloads" }

    init(key: TestKey = TestKey.rsa()) {
        self.key = key
        defaults = UserDefaults(suiteName: suite)!
        try! FileManager.default.createDirectory(atPath: bundles, withIntermediateDirectories: true)
    }

    deinit {
        defaults.removePersistentDomain(forName: suite)
        try? FileManager.default.removeItem(atPath: root)
    }

    var settings: LiveUpdateSettings {
        LiveUpdateSettings(
            autoUpdateStrategy: "none", autoDeleteBundles: true, autoBlockRolledBackBundles: true, readyTimeout: 30000,
            releaseBase: "https://shop.example.com", publicKey: key.pem, fingerprint: TestRelease.fingerprint, builtInOrder: builtInOrder)
    }

    var pins: LiveUpdatePins {
        try! LiveUpdatePins.make(settings, appId: TestRelease.appId).get()
    }

    func environment(_ pins: LiveUpdatePins) -> LiveUpdateGuard.Environment {
        LiveUpdateGuard.Environment(
            bundles: bundles, downloads: downloads, defaults: defaults,
            currentPath: { [unowned self] in currentPath }, nextPath: { [unowned self] in nextPath }, source: source, budget: budget)
    }

    /** A guard as the app makes one at its start. */
    func makeGuard() -> LiveUpdateGuard {
        let pins = self.pins
        return LiveUpdateGuard(pins: pins, environment: environment(pins))
    }

    /** The release of `files`, which the origin serves from now on. */
    func release(_ files: [String: Data], order: Int64) -> TestRelease {
        let release = TestRelease.make(files, order: order, key: key)
        source.serve(release)
        return release
    }

    func write(_ path: String, _ data: Data) {
        try! FileManager.default.createDirectory(atPath: (path as NSString).deletingLastPathComponent, withIntermediateDirectories: true)
        try! data.write(to: URL(fileURLWithPath: path))
    }

    func bundle(_ id: String) -> String {
        bundles + "/" + id
    }

    func exists(_ path: String) -> Bool {
        LocalFile.kind(path) != .missing
    }

    /** Every path below `dir`, relative to it. */
    func tree(_ dir: String) -> [String] {
        (FileManager.default.enumerator(atPath: dir)?.allObjects as? [String] ?? []).sorted()
    }
}

/** Bytes of `text`, for short test files. */
func bytes(_ text: String) -> Data {
    Data(text.utf8)
}

/** The reason a call refused with, or nil when it did not throw a refusal. */
func refusal(_ body: () throws -> Void) -> String? {
    do {
        try body()
        return nil
    } catch let refused as BundleRefused {
        return refused.reason
    } catch {
        return "unexpected \(type(of: error))"
    }
}
