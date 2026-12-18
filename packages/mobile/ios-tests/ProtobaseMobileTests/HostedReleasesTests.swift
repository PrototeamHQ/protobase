import XCTest
@testable import ProtobaseMobile

/** The host target: a check sets a release next, a swap serves it, and a start keeps only what passes its check. */
final class HostedReleasesTests: XCTestCase {
    private let app = TestApp()
    private var root: String { app.root + "/hosted" }
    private var builtInFiles: String { app.root + "/App.app/public" }

    override func setUp() {
        app.write(builtInFiles + "/index.html", bytes("<p>own</p>"))
    }

    private func hosted() -> HostedReleases {
        HostedReleases(pins: app.pins, source: app.source, builtInFiles: URL(fileURLWithPath: builtInFiles), storage: .init(root: root, defaults: app.defaults))
    }

    // The release of `order`, which the origin serves from now on.
    private func offer(_ order: Int64) -> TestRelease {
        app.release(["index.html": bytes("<p>\(order)</p>")], order: order)
    }

    private func check(_ releases: HostedReleases) -> HostedCheck {
        let done = expectation(description: "check")
        var outcome: HostedCheck?
        releases.check {
            outcome = $0
            done.fulfill()
        }
        wait(for: [done], timeout: 10)
        return outcome!
    }

    private func index(_ folder: URL) -> String {
        String(decoding: try! Data(contentsOf: folder.appendingPathComponent("index.html")), as: UTF8.self)
    }

    func testServesTheBuiltInFilesUntilASwap() {
        let releases = hosted()
        let release = offer(2000)
        XCTAssertEqual(check(releases), .ready(URL(fileURLWithPath: root + "/bundles/" + release.bundleId, isDirectory: true)))
        XCTAssertEqual(index(releases.currentFiles), "<p>own</p>")
        XCTAssertTrue(releases.swap())
        XCTAssertEqual(index(releases.currentFiles), "<p>2000</p>")
        XCTAssertNil(releases.nextFiles)
        XCTAssertFalse(releases.swap())
    }

    func testTheReleaseItServesOrServesNextChangesNothing() {
        let releases = hosted()
        _ = offer(2000)
        guard case .ready = check(releases) else { return XCTFail("the release was not set next") }
        XCTAssertEqual(check(releases), .unchanged)
        XCTAssertTrue(releases.swap())
        XCTAssertEqual(check(releases), .unchanged)
        XCTAssertNil(releases.nextFiles)
    }

    func testAnOriginWithoutAReleaseChangesNothing() {
        let releases = hosted()
        XCTAssertEqual(check(releases), .refused("the server answered 404 for \(ReleaseStatement.file)"))
        XCTAssertNil(releases.nextFiles)
        XCTAssertEqual(index(releases.currentFiles), "<p>own</p>")
    }

    func testANewerReleaseReplacesTheOneSetNextAndTheSwapDeletesTheOld() {
        let releases = hosted()
        let first = offer(2000)
        _ = check(releases)
        XCTAssertTrue(releases.swap())
        let second = offer(3000)
        _ = check(releases)
        let third = offer(4000)
        _ = check(releases)
        XCTAssertFalse(app.exists(root + "/bundles/" + second.bundleId))
        XCTAssertTrue(releases.swap())
        XCTAssertEqual(index(releases.currentFiles), "<p>4000</p>")
        XCTAssertEqual(app.tree(root + "/bundles").filter { !$0.contains("/") }, [third.bundleId])
        XCTAssertFalse(app.exists(root + "/bundles/" + first.bundleId))
    }

    func testRefusesAnOlderReleaseThanTheOneServed() {
        let releases = hosted()
        _ = offer(3000)
        _ = check(releases)
        releases.swap()
        _ = offer(2000)
        XCTAssertEqual(check(releases), .refused("it is older than a release the app downloaded"))
        XCTAssertEqual(index(releases.currentFiles), "<p>3000</p>")
    }

    func testRefusesAReleaseOfAnotherKey() {
        let releases = hosted()
        let other = TestRelease.make(["index.html": bytes("<p>x</p>")], order: 2000, key: TestKey.rsa())
        app.source.serve(other)
        guard case .refused = check(releases) else { return XCTFail("a release of another key was taken") }
        XCTAssertNil(releases.nextFiles)
    }

    func testARestartKeepsTheSwappedReleaseWhileItPassesItsCheck() {
        let release = offer(2000)
        let first = hosted()
        _ = check(first)
        first.swap()
        XCTAssertEqual(index(hosted().currentFiles), "<p>2000</p>")
        app.write(root + "/bundles/" + release.bundleId + "/planted.js", bytes("evil"))
        let restarted = hosted()
        XCTAssertEqual(index(restarted.currentFiles), "<p>own</p>")
        XCTAssertFalse(app.exists(root + "/bundles/" + release.bundleId))
    }

    func testARestartDropsAReleaseNotAboveTheBuiltInFilesOfAnUpdatedApp() {
        _ = offer(2000)
        let first = hosted()
        _ = check(first)
        first.swap()
        app.builtInOrder = "5000"
        XCTAssertEqual(index(hosted().currentFiles), "<p>own</p>")
    }

    func testARestartDropsAReleaseSetNextNotAboveTheBuiltInFilesOfAnUpdatedApp() {
        _ = offer(2000)
        _ = check(hosted())
        app.builtInOrder = "5000"
        let restarted = hosted()
        XCTAssertNil(restarted.nextFiles)
        XCTAssertFalse(restarted.swap())
        XCTAssertEqual(index(restarted.currentFiles), "<p>own</p>")
    }

    func testAReadyReleaseIsThereWhileItsDoneRuns() {
        let releases = hosted()
        _ = offer(2000)
        let third = TestRelease.make(["index.html": bytes("<p>3000</p>")], order: 3000, key: app.key)
        let done = expectation(description: "both checks")
        done.expectedFulfillmentCount = 2
        var present: Bool?
        releases.check { outcome in
            if case let .ready(folder) = outcome { present = self.app.exists(folder.path) }
            self.app.source.serve(third)
            done.fulfill()
        }
        releases.check { _ in done.fulfill() }
        wait(for: [done], timeout: 10)
        XCTAssertEqual(present, true)
        XCTAssertTrue(releases.swap())
        XCTAssertEqual(index(releases.currentFiles), "<p>3000</p>")
    }

    func testMakeRefusesAName() {
        let settings = HostedReleaseSettings(releaseBase: "https://shop.example.com", publicKey: app.key.pem, fingerprint: TestRelease.fingerprint, builtInOrder: "1000")
        guard case .failure = HostedReleases.make(settings, builtInFiles: URL(fileURLWithPath: builtInFiles), name: "../x", appId: TestRelease.appId) else { return XCTFail("a name with a separator was taken") }
        guard case .success = HostedReleases.make(settings, builtInFiles: URL(fileURLWithPath: builtInFiles), name: "test-" + UUID().uuidString, appId: TestRelease.appId) else { return XCTFail("the settings were refused") }
    }
}
