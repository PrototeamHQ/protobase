import XCTest
@testable import ProtobaseMobile

/** Downloads through the guard, as the plugin does: into the downloads folder, then moved into the bundles folder. */
final class ReleaseDownloadTests: XCTestCase {
    private let app = TestApp()
    private lazy var guarded = app.makeGuard()
    private let v1 = ["index.html": bytes("<p>1</p>"), "assets/app.js": bytes("one"), "assets/lib.js": bytes("lib")]

    // Downloads what the source serves: nil when it was taken, as release `id` when one is given.
    private func download(_ id: String? = nil, file: StaticString = #filePath, line: UInt = #line) -> String? {
        refusal {
            let taken = try guarded.download()
            if let id { XCTAssertEqual(taken, id, file: file, line: line) }
        }
    }

    // Nothing was left outside the bundles folder, and nothing of a refused download is in it.
    private func assertNothingLeft(_ id: String, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertEqual(app.tree(app.downloads), [], file: file, line: line)
        XCTAssertFalse(app.exists(app.bundle(id)), file: file, line: line)
    }

    func testDownloadsTheReleaseItsStatementNames() throws {
        let release = app.release(v1, order: [2000])
        XCTAssertNil(download(release.bundleId))
        XCTAssertEqual(app.tree(app.bundle(release.bundleId)), ["assets", "assets/app.js", "assets/lib.js", ReleaseManifest.file, "index.html", ReleaseStatement.file].sorted())
        XCTAssertEqual(try Data(contentsOf: URL(fileURLWithPath: app.bundle(release.bundleId) + "/assets/app.js")), bytes("one"))
        XCTAssertEqual(try Data(contentsOf: URL(fileURLWithPath: app.bundle(release.bundleId) + "/" + ReleaseStatement.file)), release.statement)
        XCTAssertEqual(try ReleaseManifest.parse(Data(contentsOf: URL(fileURLWithPath: app.bundle(release.bundleId) + "/" + ReleaseManifest.file))), try ReleaseManifest.parse(release.manifest))
        XCTAssertEqual(app.source.requests, [ReleaseStatement.file, "assets/app.js", "assets/lib.js", "index.html"])
        XCTAssertEqual(app.tree(app.downloads), [])
    }

    func testCopiesTheFilesTheBinaryHasOnTheFirstUpdate() {
        app.buildIn(["index.html": bytes("<p>0</p>"), "assets/lib.js": bytes("lib")])
        let release = app.release(v1, order: [2000])
        XCTAssertNil(download(release.bundleId))
        XCTAssertEqual(app.source.requests, [ReleaseStatement.file, "assets/app.js", "index.html"])
    }

    func testDownloadsOnlyTheFilesThatChangedFromTheRunningBundle() {
        let first = app.release(v1, order: [2000])
        XCTAssertNil(download(first.bundleId))
        app.currentPath = app.bundle(first.bundleId)
        var v2 = v1
        v2["assets/app.js"] = bytes("two")
        // Moved, same content: copied by its checksum.
        v2["assets/moved.js"] = v2.removeValue(forKey: "assets/lib.js")
        let second = app.release(v2, order: [3000])
        app.source.requests = []
        XCTAssertNil(download(second.bundleId))
        XCTAssertEqual(app.source.requests, [ReleaseStatement.file, "assets/app.js"])
    }

    // Security case 12: a running bundle's file under the new href but with other bytes is not reused by its name.
    func testReusesAFileOnlyByItsContent() {
        let first = app.release(["index.html": bytes("<p>1</p>"), "assets/app.js": bytes("old")], order: [2000])
        XCTAssertNil(download(first.bundleId))
        app.currentPath = app.bundle(first.bundleId)
        let second = app.release(["index.html": bytes("<p>1</p>"), "assets/app.js": bytes("new")], order: [3000])
        app.source.requests = []
        XCTAssertNil(download(second.bundleId))
        XCTAssertEqual(app.source.requests, [ReleaseStatement.file, "assets/app.js"])
        XCTAssertEqual(try Data(contentsOf: URL(fileURLWithPath: app.bundle(second.bundleId) + "/assets/app.js")), bytes("new"))
    }

    // Security case 12: a copy whose bytes are not the manifest's after the copy is dropped, and the signed file fetched.
    func testFetchesAFileWhoseCopyIsNotTheOneTheManifestNames() throws {
        app.buildIn(["index.html": bytes("<p>0</p>"), "assets/lib.js": bytes("lib")])
        // The binary's manifest still names lib.js by its checksum, but its bytes changed since.
        app.write(app.builtInFiles + "/assets/lib.js", bytes("LIB"))
        let release = app.release(v1, order: [2000])
        XCTAssertNil(download(release.bundleId))
        XCTAssertTrue(app.source.requests.contains("assets/lib.js"))
        XCTAssertEqual(try Data(contentsOf: URL(fileURLWithPath: app.bundle(release.bundleId) + "/assets/lib.js")), bytes("lib"))
    }

    // Security case 1.
    func testRefusesAReleaseSignedWithAnotherKey() {
        let forged = TestRelease.make(v1, order: [2000], key: app.key, signer: TestKey.rsa())
        app.source.serve(forged)
        XCTAssertEqual(download(), "its statement is not signed with the app's key")
        XCTAssertEqual(app.source.requests, [ReleaseStatement.file])
        assertNothingLeft(forged.bundleId)
    }

    // A downgrade: an older release's statement served again after a newer one was taken.
    func testRefusesAnOlderRelease() {
        let old = TestRelease.make(v1, order: [2000], key: app.key)
        _ = app.release(["index.html": bytes("<p>2</p>")], order: [3000])
        XCTAssertNil(download())
        app.source.serve(old)
        XCTAssertEqual(download(), "it is older than a release the app downloaded")
        XCTAssertEqual(app.source.requests.last, ReleaseStatement.file)
        assertNothingLeft(old.bundleId)
    }

    // Swap: two signed files of the release answered under each other's href, again after the retry.
    func testRefusesFilesSwappedBetweenHrefs() {
        let release = app.release(v1, order: [2000])
        app.source.files["assets/app.js"] = bytes("lib")
        app.source.files["assets/lib.js"] = bytes("one")
        XCTAssertEqual(download(), "its assets/app.js is not the file its manifest names")
        assertNothingLeft(release.bundleId)
    }

    // Replay: the same href's answer from an earlier release signed with the same key.
    func testRefusesAnEarlierReleasesAnswerForTheSameHref() {
        let earlier = TestRelease.make(v1, order: [2000], key: app.key)
        var v2 = v1
        v2["assets/app.js"] = bytes("two")
        let later = app.release(v2, order: [3000])
        app.source.files["assets/app.js"] = earlier.files["assets/app.js"]
        XCTAssertEqual(download(), "its assets/app.js is not the file its manifest names")
        assertNothingLeft(later.bundleId)
    }

    // Security case 11: a file served larger than its manifest says is refused and not kept.
    func testRefusesAFileLargerThanItsManifestSays() {
        let release = app.release(v1, order: [2000])
        app.source.files["assets/app.js"] = bytes("one and more")
        XCTAssertEqual(download(), "its assets/app.js is larger than its manifest says")
        assertNothingLeft(release.bundleId)
    }

    // The release base switched releases between its statement and a file: one quiet retry takes the new release whole.
    func testRetriesOnceFromAFreshStatementWhenTheReleaseChangesMidDownload() {
        let a = app.release(v1, order: [2000])
        var v2 = v1
        v2["assets/app.js"] = bytes("two")
        let b = TestRelease.make(v2, order: [3000], key: app.key)
        app.source.before = { [unowned self] asked in
            if asked == "assets/app.js" && app.source.statement == a.statement { app.source.serve(b) }
        }
        XCTAssertNil(download(b.bundleId))
        XCTAssertEqual(app.source.requests, [ReleaseStatement.file, "assets/app.js", ReleaseStatement.file, "assets/app.js", "assets/lib.js", "index.html"])
        XCTAssertTrue(app.exists(app.bundle(b.bundleId)))
        assertNothingLeft(a.bundleId)
        XCTAssertEqual(try Data(contentsOf: URL(fileURLWithPath: app.bundle(b.bundleId) + "/assets/app.js")), bytes("two"))
    }

    // A release base that keeps answering with files its statement does not name fails after exactly one retry.
    func testRefusesAfterExactlyOneRetryWhenTheFilesKeepMismatching() {
        let release = app.release(v1, order: [2000])
        app.source.files["assets/app.js"] = bytes("bad")
        XCTAssertEqual(download(), "its assets/app.js is not the file its manifest names")
        XCTAssertEqual(app.source.requests, [ReleaseStatement.file, "assets/app.js", ReleaseStatement.file, "assets/app.js"])
        assertNothingLeft(release.bundleId)
    }

    func testDoesNotRetryAnyOtherRefusal() {
        let release = app.release(v1, order: [2000])
        app.source.files["assets/app.js"] = nil
        XCTAssertEqual(download(), "the server answered 404 for assets/app.js")
        XCTAssertEqual(app.source.requests, [ReleaseStatement.file, "assets/app.js"])
        assertNothingLeft(release.bundleId)
    }

    func testRefusesAClimbingHrefOrTheStatementsNameBeforeAnyFileIsFetched() {
        for href in ["../../../escaped.js", "/tmp/escaped.js", "a\\..\\b.js", "a\0.js", "x.js", ReleaseStatement.file, "Release.JSON"] {
            let entries: [[String: Any]] = [
                ["href": "x.js", "checksum": Sha256.of(bytes("x")), "sizeInBytes": 1],
                ["href": href, "checksum": Sha256.of(bytes("x")), "sizeInBytes": 1],
            ]
            var files = ["x.js": bytes("x")]
            files[href] = bytes("x")
            let release = TestRelease.make(files, order: [2000], key: app.key, entries: entries)
            app.source.serve(release)
            app.source.requests = []
            XCTAssertNotNil(download(), href)
            XCTAssertEqual(app.source.requests, [ReleaseStatement.file], href)
            assertNothingLeft(release.bundleId)
        }
        XCTAssertEqual(app.tree(app.root).filter { $0.hasSuffix("escaped.js") }, [])
    }

    func testRefusesAReleaseNotAboveTheBuiltInFiles() {
        let release = app.release(v1, order: [1000])
        XCTAssertEqual(download(), "it is not newer than the app's built-in files")
        assertNothingLeft(release.bundleId)
    }

    // Security case 3 at download.
    func testRefusesAReleaseForAnotherApp() {
        let release = TestRelease.make(v1, order: [2000], key: app.key, appId: "net.protobase.other")
        app.source.serve(release)
        XCTAssertEqual(download(), "it is a release of another app")
        assertNothingLeft(release.bundleId)
    }

    func testTakesAReleaseThatNamesNoApp() {
        let release = app.release(v1, order: [2000], forApp: false)
        XCTAssertNil(download(release.bundleId))
    }

    // Unsigned releases, as a server without the app's key serves them.

    func testTakesAnUnsignedReleaseWithoutAKey() {
        app.signed = false
        let release = app.release(v1, order: [2000], unsigned: true)
        XCTAssertNil(download(release.bundleId))
        XCTAssertEqual(app.tree(app.bundle(release.bundleId)), ["assets", "assets/app.js", "assets/lib.js", ReleaseManifest.file, "index.html", ReleaseStatement.file].sorted())
        XCTAssertNil(refusal { try guarded.setNext(release.bundleId) {} })
    }

    func testRefusesAnUnsignedReleaseWithAKey() {
        let release = app.release(v1, order: [2000], unsigned: true)
        XCTAssertEqual(download(), "its statement is not signed with the app's key")
        XCTAssertEqual(app.source.requests, [ReleaseStatement.file])
        assertNothingLeft(release.bundleId)
    }

    // Without a key there is nothing to check a signature with: another key's, or one that is no hex, changes nothing.
    func testIgnoresASignatureWithoutAKey() {
        app.signed = false
        let forged = TestRelease.make(v1, order: [2000], key: app.key, signer: TestKey.rsa())
        app.source.serve(forged)
        XCTAssertNil(download(forged.bundleId))
        let payload = try! JSONSerialization.data(withJSONObject: ["manifest": TestRelease.entriesOf(v1), "order": [3000], "appId": TestRelease.appId] as [String: Any], options: [.sortedKeys])
        let garbled = TestRelease.unsignedStatementOf(payload, extra: ["signature": "not hex"])
        app.source.statement = garbled
        XCTAssertNil(download(TestRelease.idOf(garbled)))
    }

    // Unsigned, every other check still holds: the files, the app and the order.
    func testChecksEverythingButTheSignatureOfAnUnsignedRelease() {
        app.signed = false
        let release = app.release(v1, order: [2000], unsigned: true)
        app.source.files["assets/app.js"] = bytes("bad")
        XCTAssertEqual(download(), "its assets/app.js is not the file its manifest names")
        XCTAssertEqual(app.source.requests, [ReleaseStatement.file, "assets/app.js", ReleaseStatement.file, "assets/app.js"])
        assertNothingLeft(release.bundleId)
        app.source.serve(TestRelease.make(v1, order: [2000], key: app.key, appId: "net.protobase.other", unsigned: true))
        XCTAssertEqual(download(), "it is a release of another app")
        _ = app.release(v1, order: [1000], unsigned: true)
        XCTAssertEqual(download(), "it is not newer than the app's built-in files")
        let newer = app.release(v1, order: [3000], unsigned: true)
        XCTAssertNil(download(newer.bundleId))
        _ = app.release(["index.html": bytes("<p>2</p>")], order: [2500], unsigned: true)
        XCTAssertEqual(download(), "it is older than a release the app downloaded")
    }

    func testRefusesWithoutAStatement() {
        app.source.statement = nil
        XCTAssertEqual(download(), "the server answered 404 for release.json")
    }

    func testClearsWhatAnUnfinishedDownloadLeft() {
        app.write(app.downloads + "/leftover/index.html", bytes("x"))
        guarded.clearDownloads()
        XCTAssertFalse(app.exists(app.downloads))
    }
}
