import XCTest
@testable import ProtobaseMobile

final class ReleaseStatementTests: XCTestCase {
    private let key = TestKey.rsa()
    private let binary = ReleaseBinary(appId: TestRelease.appId, fingerprint: TestRelease.fingerprint)
    private lazy var pinned = ReleaseKey.parse(key.pem)!

    private func verify(_ release: TestRelease) -> String? {
        refusal { try binary.accept(ReleaseStatement.verify(release.statement, signature: release.signature, key: pinned)) }
    }

    private func release(order: Int64 = 2000, appId: String = TestRelease.appId, fingerprint: String = TestRelease.fingerprint) -> TestRelease {
        TestRelease.make(["index.html": bytes("a")], order: order, key: key, appId: appId, fingerprint: fingerprint)
    }

    func testTakesWhatTheBuildsComposeReleaseSigned() throws {
        let key = ReleaseKey.parse(ServerReleaseFixture.publicKey)!
        let file = ServerReleaseFixture.file(ReleaseStatement.file)
        let signature = String(decoding: ServerReleaseFixture.file(ReleaseStatement.signatureFile), as: UTF8.self)
        let statement = try ReleaseStatement.verify(file, signature: signature, key: key)
        XCTAssertEqual(statement.id, ServerReleaseFixture.bundleId)
        XCTAssertEqual(statement.order, ServerReleaseFixture.order)
        XCTAssertEqual(statement.manifest.items.map(\.href), ["assets/app.js", "index.html"])
        for item in statement.manifest.items {
            let content = ServerReleaseFixture.file(item.href)
            XCTAssertEqual(item.checksum, Sha256.of(content))
            XCTAssertEqual(item.size, Int64(content.count))
        }
        let binary = ReleaseBinary(appId: ServerReleaseFixture.appId, fingerprint: ServerReleaseFixture.fingerprint)
        XCTAssertNoThrow(try binary.accept(statement))
    }

    func testTakesAReleaseOfThisBinaryNamedByItsBytes() throws {
        let release = release()
        XCTAssertNil(verify(release))
        XCTAssertEqual(try ReleaseStatement.verify(release.statement, signature: release.signature, key: pinned).id, release.bundleId)
        XCTAssertEqual(try ReleaseStatement.verify(release.statement, signature: release.signature, key: pinned).bytes, release.statement)
    }

    // Security case 1.
    func testRefusesAStatementSignedWithAnotherKey() {
        let forged = TestRelease.make(["index.html": bytes("a")], order: 2000, key: key, signer: TestKey.rsa())
        XCTAssertEqual(verify(forged), "its statement is not signed with the app's key")
    }

    func testRefusesAStatementUnderAnotherId() {
        let app = TestApp(key: key)
        let a = release()
        let b = release(order: 3000)
        let dir = app.bundle(b.bundleId)
        for (href, data) in a.served { app.write(dir + "/" + href, data) }
        XCTAssertEqual(refusal { _ = try ReleaseStatement.read(dir, bundleId: b.bundleId, key: pinned) }, "its id does not name its statement")
    }

    func testRefusesAPayloadChangedAfterSigning() {
        let changed = TestRelease.make(["index.html": bytes("a")], order: 2000, key: key, payload: { signed in
            Data(String(decoding: signed, as: UTF8.self).replacingOccurrences(of: "2000", with: "9000").utf8)
        })
        // Signed over the original payload, carrying the changed one.
        XCTAssertEqual(verify(changed), "its statement is not signed with the app's key")
    }

    func testRefusesAStatementWithoutASignature() {
        let statement = release().statement
        XCTAssertEqual(refusal { _ = try ReleaseStatement.verify(statement, signature: nil, key: pinned) }, "its statement has no Protobase-Release-Signature header")
    }

    func testRefusesAPayloadThatSaysMoreOrLessOrOtherTypes() {
        let base: [String: Any] = ["manifest": [] as [Any], "order": 2000, "appId": TestRelease.appId, "fingerprint": TestRelease.fingerprint]
        var cases: [(String, [String: Any])] = []
        var extra = base
        extra["channel"] = "beta"
        cases.append(("its statement does not say exactly what binds it", extra))
        var missing = base
        missing["order"] = nil
        cases.append(("its statement does not say exactly what binds it", missing))
        for order: Any in [true, 1.5, -1, 0, Int64(1_000_000_000_000_000_000), [2000], "2000"] {
            var bad = base
            bad["order"] = order
            cases.append(("its statement names no order", bad))
        }
        var hashManifest = base
        hashManifest["manifest"] = Sha256.of(bytes("[]"))
        cases.append(("its statement names no manifest", hashManifest))
        var badFingerprint = base
        badFingerprint["fingerprint"] = TestRelease.fingerprint.uppercased()
        cases.append(("its statement names no fingerprint", badFingerprint))
        var noApp = base
        noApp["appId"] = ""
        cases.append(("its statement names no app", noApp))
        for (reason, fields) in cases {
            let payload = try! JSONSerialization.data(withJSONObject: fields)
            let signature = TestRelease.signatureOf(payload, key: key)
            XCTAssertEqual(refusal { _ = try ReleaseStatement.verify(payload, signature: signature, key: pinned) }, reason, "\(fields)")
        }
    }

    // Security case 3.
    func testRefusesAReleaseOfAnotherApp() {
        XCTAssertEqual(verify(release(appId: "net.protobase.other")), "it is a release of another app")
    }

    // Security case 5.
    func testRefusesAReleaseForAnotherBinary() {
        XCTAssertEqual(verify(release(fingerprint: "fedcba9876543210")), "it is a release for another binary")
    }

    func testRefusesAStatementThatIsTooLarge() {
        let statement = Data(count: ReleaseStatement.maxBytes + 1)
        XCTAssertEqual(refusal { _ = try ReleaseStatement.verify(statement, signature: nil, key: pinned) }, "its statement is too large")
    }
}
