import XCTest
@testable import ProtobaseMobile

/** Downloads through the guard, as the plugin does: into the downloads folder, then moved into the bundles folder. */
final class ReleaseDownloadTests: XCTestCase {
    private let app = TestApp()
    private lazy var guarded = app.makeGuard()
    private let v1 = ["index.html": bytes("<p>1</p>"), "assets/app.js": bytes("one"), "assets/lib.js": bytes("lib")]

    private func download() -> String? {
        refusal { _ = try guarded.download() }
    }

    // Nothing was left outside the bundles folder, and nothing of a refused download is in it.
    private func assertNothingLeft(_ id: String, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertEqual(app.tree(app.downloads), [], file: file, line: line)
        XCTAssertFalse(app.exists(app.bundle(id)), file: file, line: line)
    }

    func testDownloadsTheReleaseTheBaseServesAndNamesIt() throws {
        let release = app.release(v1, order: 2000)
        XCTAssertEqual(try guarded.download(), release.bundleId)
        XCTAssertEqual(app.tree(app.bundle(release.bundleId)), ["assets", "assets/app.js", "assets/lib.js", "index.html", ReleaseStatement.file, ReleaseStatement.signatureFile].sorted())
        XCTAssertEqual(try Data(contentsOf: URL(fileURLWithPath: app.bundle(release.bundleId) + "/assets/app.js")), bytes("one"))
        let sidecar = URL(fileURLWithPath: app.bundle(release.bundleId) + "/" + ReleaseStatement.signatureFile)
        XCTAssertEqual(try Data(contentsOf: sidecar), bytes(release.signature))
        XCTAssertEqual(app.tree(app.downloads), [])
        XCTAssertEqual(app.source.requests, [ReleaseStatement.file, "assets/app.js", "assets/lib.js", "index.html"])
    }

    func testNamesTheReleaseItHoldsWithoutDownloadingItAgain() throws {
        let release = app.release(v1, order: 2000)
        XCTAssertEqual(try guarded.download(), release.bundleId)
        app.source.clearRequests()
        XCTAssertEqual(try guarded.download(), release.bundleId)
        XCTAssertEqual(app.source.requests, [ReleaseStatement.file])
    }

    // A download cut short after the folder moved into place left the mark below it: naming it raises the mark.
    func testRaisesTheHighestOrderForAReleaseItHolds() throws {
        let release = app.release(v1, order: 2000)
        XCTAssertEqual(try guarded.download(), release.bundleId)
        app.defaults.removeObject(forKey: LiveUpdateMarks.key)
        XCTAssertEqual(try guarded.download(), release.bundleId)
        XCTAssertEqual(try LiveUpdateMarks(defaults: app.defaults).highest(), 2000)
    }

    func testDownloadsOnlyAFewReleasesARun() {
        for order in Int64(2000)...2002 {
            _ = app.release(["index.html": bytes("<p>\(order)</p>")], order: order)
            XCTAssertNil(download())
        }
        let fourth = app.release(["index.html": bytes("<p>4</p>")], order: 2003)
        XCTAssertEqual(download(), "the app downloaded too many releases in this run")
        assertNothingLeft(fourth.bundleId)
    }

    // Security case 1.
    func testRefusesAReleaseSignedWithAnotherKey() {
        let forged = TestRelease.make(v1, order: 2000, key: app.key, signer: TestKey.rsa())
        app.source.serve(forged)
        XCTAssertEqual(download(), "its statement is not signed with the app's key")
        XCTAssertEqual(app.source.requests, [ReleaseStatement.file])
        assertNothingLeft(forged.bundleId)
    }

    // A downgrade: an older release served after a newer one was downloaded.
    func testRefusesAnOlderReleaseThanOneItDownloaded() {
        let old = TestRelease.make(v1, order: 2000, key: app.key)
        _ = app.release(["index.html": bytes("<p>2</p>")], order: 3000)
        XCTAssertNil(download())
        app.source.serve(old)
        XCTAssertEqual(download(), "it is older than a release the app downloaded")
        assertNothingLeft(old.bundleId)
    }

    func testRequiresTheMatchingSignatureInTheStatementResponse() {
        let release = app.release(v1, order: 2000)
        app.source.signature = nil
        XCTAssertEqual(download(), "its statement has no Protobase-Release-Signature header")
        XCTAssertEqual(app.source.requests, [ReleaseStatement.file])
        app.source.signature = release.signature + ", " + release.signature
        XCTAssertEqual(download(), "its statement's signature is malformed")
        app.source.signature = release.signature
        app.source.files[ReleaseStatement.file] = release.statement + bytes(" ")
        XCTAssertEqual(download(), "its statement is not signed with the app's key")
        assertNothingLeft(release.bundleId)
    }

    // Swap: two signed files of the release answered under each other's href.
    func testRefusesFilesSwappedBetweenHrefs() {
        let release = app.release(v1, order: 2000)
        app.source.files["assets/app.js"] = bytes("lib")
        app.source.files["assets/lib.js"] = bytes("one")
        XCTAssertNotNil(download())
        assertNothingLeft(release.bundleId)
    }

    // Replay: the same href's answer from an earlier release signed with the same key, as the origin moves on.
    func testRefusesAnEarlierReleasesAnswerForTheSameHref() {
        let earlier = TestRelease.make(v1, order: 2000, key: app.key)
        var v2 = v1
        v2["assets/app.js"] = bytes("two")
        let later = app.release(v2, order: 3000)
        app.source.files["assets/app.js"] = earlier.served["assets/app.js"]
        XCTAssertEqual(download(), "its assets/app.js is not the file its manifest names")
        assertNothingLeft(later.bundleId)
    }

    // Security case 11: a file served larger than its manifest says is refused and not kept.
    func testRefusesAFileLargerThanItsManifestSays() {
        let release = app.release(v1, order: 2000)
        app.source.files["assets/app.js"] = bytes("one and more")
        XCTAssertEqual(download(), "its assets/app.js is larger than 3 bytes")
        assertNothingLeft(release.bundleId)
    }

    // A manifest whose href climbs out is refused before any file is fetched or written.
    func testRefusesAClimbingHrefBeforeAnyFileIsWritten() {
        for href in ["../../../escaped.js", "/tmp/escaped.js", "a\\..\\b.js", "a\0.js", "x.js"] {
            let manifest: [[String: Any]] = [
                ["href": "x.js", "checksum": Sha256.of(bytes("x")), "sizeInBytes": 1],
                ["href": href, "checksum": Sha256.of(bytes("x")), "sizeInBytes": 1],
            ]
            var files = ["x.js": bytes("x")]
            files[href] = bytes("x")
            let release = TestRelease.make(files, order: 2000, key: app.key, manifest: manifest)
            app.source.serve(release)
            app.source.clearRequests()
            XCTAssertNotNil(download(), href)
            XCTAssertEqual(app.source.requests, [ReleaseStatement.file], href)
            assertNothingLeft(release.bundleId)
        }
        XCTAssertEqual(app.tree(app.root).filter { $0.hasSuffix("escaped.js") }, [])
    }

    func testRefusesAReleaseNotAboveTheBuiltInFiles() {
        let release = app.release(v1, order: 1000)
        XCTAssertEqual(download(), "it is not newer than the app's built-in files")
        assertNothingLeft(release.bundleId)
    }

    // Security cases 3 and 5 at download.
    func testRefusesAReleaseForAnotherAppOrBinary() {
        for (release, reason) in [
            (TestRelease.make(v1, order: 2000, key: app.key, appId: "net.protobase.other"), "it is a release of another app"),
            (TestRelease.make(v1, order: 2000, key: app.key, fingerprint: "fedcba9876543210"), "it is a release for another binary"),
        ] {
            app.source.serve(release)
            XCTAssertEqual(download(), reason)
            assertNothingLeft(release.bundleId)
        }
    }

    func testRefusesARolledBackRelease() {
        let release = app.release(v1, order: 2000)
        app.defaults.set("other1," + release.bundleId, forKey: BlockedBundles.key)
        XCTAssertEqual(download(), "it was rolled back")
        assertNothingLeft(release.bundleId)
    }

    func testClearsWhatAnUnfinishedDownloadLeft() {
        app.write(app.downloads + "/leftover/index.html", bytes("x"))
        guarded.clearDownloads()
        XCTAssertFalse(app.exists(app.downloads))
    }
}
