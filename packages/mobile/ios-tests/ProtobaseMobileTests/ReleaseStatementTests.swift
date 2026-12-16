import XCTest
@testable import ProtobaseMobile

final class ReleaseStatementTests: XCTestCase {
    private let key = TestKey.rsa()
    private let binary = ReleaseBinary(appId: TestRelease.appId)
    private lazy var pinned = ReleaseKey.parse(key.pem)!
    private let entries: [[String: Any]] = [["href": "index.html", "checksum": Sha256.of(bytes("a")), "sizeInBytes": 1]]

    private func verify(_ release: TestRelease, by binary: ReleaseBinary? = nil) -> String? {
        refusal { try (binary ?? self.binary).accept(ReleaseStatement.verify(release.statement, bundleId: release.bundleId, key: pinned)) }
    }

    private func release(order: [Int64] = [2000], appId: String? = TestRelease.appId) -> TestRelease {
        TestRelease.make(["index.html": bytes("a")], order: order, key: key, appId: appId)
    }

    // The statement of `fields`, signed with the test's key, or why it was refused.
    private func verify(fields: [String: Any]) -> String? {
        let statement = TestRelease.statementOf(try! JSONSerialization.data(withJSONObject: fields), key: key)
        return refusal { _ = try ReleaseStatement.verify(statement, bundleId: TestRelease.idOf(statement), key: pinned) }
    }

    func testTakesWhatTheServerSigned() throws {
        let key = ReleaseKey.parse(ServerReleaseFixture.publicKey)!
        let file = ServerReleaseFixture.file(ReleaseStatement.file)
        XCTAssertEqual(ReleaseStatement.id(of: file), ServerReleaseFixture.bundleId)
        let statement = try ReleaseStatement.verify(file, bundleId: ServerReleaseFixture.bundleId, key: key)
        XCTAssertEqual(statement.order, ServerReleaseFixture.order)
        XCTAssertEqual(statement.appId, ServerReleaseFixture.appId)
        XCTAssertEqual(statement.manifest.items.map(\.href), ["assets/app.js", "index.html"])
        for item in statement.manifest.items {
            XCTAssertEqual(item.checksum, Sha256.of(ServerReleaseFixture.file(item.href)))
            XCTAssertEqual(item.size, Int64(ServerReleaseFixture.file(item.href).count))
        }
        XCTAssertNoThrow(try ReleaseBinary(appId: ServerReleaseFixture.appId).accept(statement))
        XCTAssertThrowsError(try ReleaseBinary(appId: "net.protobase.other").accept(statement))
    }

    func testTheIdIsTheFirst16HexOfTheSha256OfItsBytes() {
        let release = release()
        XCTAssertEqual(release.bundleId, String(Sha256.of(release.statement).prefix(16)))
        XCTAssertEqual(ReleaseStatement.id(of: release.statement), release.bundleId)
        XCTAssertTrue(BundlesFolder.isBundleIdShape(release.bundleId))
    }

    func testTakesAReleaseOfThisApp() {
        XCTAssertNil(verify(release()))
    }

    // Security case 1.
    func testRefusesAStatementSignedWithAnotherKey() {
        let forged = TestRelease.make(["index.html": bytes("a")], order: [2000], key: key, signer: TestKey.rsa())
        XCTAssertEqual(verify(forged), "its statement is not signed with the app's key")
    }

    func testRefusesAStatementUnderAnotherId() {
        let a = release()
        let b = release(order: [3000])
        XCTAssertEqual(refusal { _ = try ReleaseStatement.verify(a.statement, bundleId: b.bundleId, key: pinned) }, "its id does not name its statement")
    }

    func testRefusesAPayloadChangedAfterSigning() {
        let changed = TestRelease.make(["index.html": bytes("a")], order: [2000], key: key, payload: { signed in
            Data(String(decoding: signed, as: UTF8.self).replacingOccurrences(of: "2000", with: "9000").utf8)
        })
        // Signed over the original payload, carrying the changed one.
        XCTAssertEqual(verify(changed), "its statement is not signed with the app's key")
    }

    func testRefusesAPayloadThatSaysMoreOrLessOrOtherTypes() {
        let base: [String: Any] = ["manifest": entries, "order": [2000], "appId": TestRelease.appId]
        var cases: [(String, [String: Any])] = []
        for name in ["channel", "url", "required"] {
            var extra = base
            extra[name] = "x"
            cases.append(("its statement does not say exactly what binds it", extra))
        }
        for name in ["order", "manifest"] {
            var missing = base
            missing[name] = nil
            cases.append(("its statement does not say exactly what binds it", missing))
        }
        for order: Any in [[true], [1.5], [-1], [], Array(repeating: 1, count: 9), "2000"] {
            var bad = base
            bad["order"] = order
            cases.append(("its statement names no order", bad))
        }
        for manifest: Any in [Sha256.of(bytes("[]")), ["index.html": 1], NSNull()] {
            var bad = base
            bad["manifest"] = manifest
            cases.append(("its manifest is malformed", bad))
        }
        var climbing = base
        climbing["manifest"] = [["href": "../x", "checksum": Sha256.of(bytes("a")), "sizeInBytes": 1]]
        cases.append(("its manifest names a file outside its folder", climbing))
        var statementName = base
        statementName["manifest"] = [["href": ReleaseStatement.file, "checksum": Sha256.of(bytes("a")), "sizeInBytes": 1]]
        cases.append(("its manifest lists release.json twice, or a name of the updater's", statementName))
        for appId: Any in ["", 7, NSNull(), [TestRelease.appId]] {
            var badApp = base
            badApp["appId"] = appId
            cases.append(("its statement names no app", badApp))
        }
        for (reason, fields) in cases {
            XCTAssertEqual(verify(fields: fields), reason, "\(fields)")
        }
    }

    // A statement of an old shape, which bound a release to a binary and a shell version, is refused whole.
    func testRefusesAStatementWithTheOldBindings() {
        let extras: [[String: Any]] = [
            ["fingerprint": "0123456789abcdef"],
            ["shellVersion": "0.57.1"],
            ["fingerprint": "0123456789abcdef", "shellVersion": "0.57.1"],
        ]
        for withApp in [true, false] {
            for extra in extras {
                var fields: [String: Any] = ["manifest": entries, "order": [2000]]
                if withApp { fields["appId"] = TestRelease.appId }
                XCTAssertEqual(verify(fields: fields.merging(extra) { a, _ in a }), "its statement does not say exactly what binds it", "\(extra)")
            }
        }
    }

    // Security case 3.
    func testRefusesAReleaseOfAnotherApp() {
        XCTAssertEqual(verify(release(appId: "net.protobase.other")), "it is a release of another app")
    }

    func testAReleaseThatNamesNoAppIsTakenByEveryApp() {
        let shell = release(appId: nil)
        let statement = try! ReleaseStatement.verify(shell.statement, bundleId: shell.bundleId, key: pinned)
        XCTAssertNil(statement.appId)
        XCTAssertNil(verify(shell))
        XCTAssertNil(verify(shell, by: ReleaseBinary(appId: "net.protobase.other")))
        XCTAssertNil(verify(fields: ["manifest": entries, "order": [2000]]))
    }

    func testVerifiesAnUnsignedStatementOnlyWithoutAKey() throws {
        let unsigned = TestRelease.make(["index.html": bytes("a")], order: [2000], key: key, unsigned: true)
        XCTAssertNil(Json.parse(unsigned.statement).flatMap { ($0 as? [String: Any])?["signature"] })
        let statement = try ReleaseStatement.verify(unsigned.statement, bundleId: unsigned.bundleId, key: nil)
        XCTAssertEqual(statement.order, [2000])
        XCTAssertEqual(statement.appId, TestRelease.appId)
        XCTAssertEqual(refusal { _ = try ReleaseStatement.verify(unsigned.statement, bundleId: unsigned.bundleId, key: pinned) }, "its statement is not signed with the app's key")
        // A signature, of any key or none that parses, is not read without a key.
        let forged = TestRelease.make(["index.html": bytes("a")], order: [2000], key: key, signer: TestKey.rsa())
        XCTAssertNoThrow(try ReleaseStatement.verify(forged.statement, bundleId: forged.bundleId, key: nil))
        let payload = try JSONSerialization.data(withJSONObject: ["manifest": entries, "order": [2000]] as [String: Any])
        let garbled = TestRelease.unsignedStatementOf(payload, extra: ["signature": 7])
        XCTAssertNoThrow(try ReleaseStatement.verify(garbled, bundleId: TestRelease.idOf(garbled), key: nil))
        XCTAssertEqual(refusal { _ = try ReleaseStatement.verify(garbled, bundleId: TestRelease.idOf(garbled), key: pinned) }, "its statement is not signed with the app's key")
    }

    // Unsigned, the payload is held to the same shape.
    func testHoldsAnUnsignedPayloadToTheSameShape() {
        func verify(_ fields: [String: Any]) -> String? {
            let statement = TestRelease.unsignedStatementOf(try! JSONSerialization.data(withJSONObject: fields))
            return refusal { _ = try ReleaseStatement.verify(statement, bundleId: TestRelease.idOf(statement), key: nil) }
        }
        XCTAssertNil(verify(["manifest": entries, "order": [2000], "appId": TestRelease.appId]))
        XCTAssertEqual(verify(["manifest": entries, "order": [2000], "fingerprint": "0123456789abcdef"]), "its statement does not say exactly what binds it")
        XCTAssertEqual(verify(["manifest": entries, "order": []]), "its statement names no order")
        XCTAssertEqual(verify(["manifest": "x", "order": [2000]]), "its manifest is malformed")
        XCTAssertEqual(refusal { _ = try ReleaseStatement.verify(bytes(#"{"signature":"00"}"#), bundleId: TestRelease.idOf(bytes(#"{"signature":"00"}"#)), key: nil) }, "its statement is malformed")
    }

    func testRefusesAStatementThatIsTooLarge() {
        let statement = Data(count: ReleaseStatement.maxBytes + 1)
        XCTAssertEqual(ReleaseStatement.maxBytes, 1024 * 1024)
        XCTAssertEqual(refusal { _ = try ReleaseStatement.verify(statement, bundleId: "x", key: pinned) }, "its statement is too large")
    }
}
