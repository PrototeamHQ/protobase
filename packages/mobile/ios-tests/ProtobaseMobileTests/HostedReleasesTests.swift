import XCTest
@testable import ProtobaseMobile

/** The host target: a check sets a release next, a swap serves it, and a start keeps only what passes its check. */
final class HostedReleasesTests: XCTestCase {
    private let app = TestApp()
    private var root: String { app.root + "/hosted" }

    override func setUp() {
        app.buildIn(["index.html": bytes("<p>own</p>")])
        app.source.statement = nil
    }

    private func hosted() -> HostedReleases {
        HostedReleases(pins: app.hostPins, source: app.source, builtInFiles: URL(fileURLWithPath: app.builtInFiles), storage: .init(root: root, defaults: app.defaults))
    }

    // A shell release of order `order`, which the release base then serves.
    private func offer(_ order: Int64) -> TestRelease {
        app.release(["index.html": bytes("<p>\(order)</p>")], order: [order], forApp: false)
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

    // The statement alone says whether anything changed: no file is fetched for the release set next or swapped in.
    func testNoStatementOrTheReleaseSetNextOrRunningChangesNothing() {
        let releases = hosted()
        XCTAssertEqual(check(releases), .unchanged)
        XCTAssertNil(releases.nextFiles)
        _ = offer(2000)
        guard case .ready = check(releases) else { return XCTFail("the release was not set next") }
        app.source.requests = []
        XCTAssertEqual(check(releases), .unchanged)
        XCTAssertTrue(releases.swap())
        XCTAssertEqual(check(releases), .unchanged)
        XCTAssertEqual(app.source.requests, [ReleaseStatement.file, ReleaseStatement.file])
    }

    func testARolledBackReleaseChangesNothing() {
        let releases = hosted()
        let release = offer(2000)
        app.defaults.set(release.bundleId, forKey: BlockedBundles.key)
        XCTAssertEqual(check(releases), .unchanged)
        XCTAssertEqual(app.source.requests, [ReleaseStatement.file])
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

    func testTakesAReleaseForEveryAppOrForTheHostsOwnAndRefusesAnotherApps() {
        let releases = hosted()
        _ = app.release(["index.html": bytes("<p>own app</p>")], order: [2000])
        guard case .ready = check(releases) else { return XCTFail("a release for the host's app was refused") }
        app.source.serve(TestRelease.make(["index.html": bytes("<p>x</p>")], order: [3000], key: app.key, appId: "net.protobase.other"))
        XCTAssertEqual(check(releases), .refused("it is a release of another app"))
    }

    func testRefusesAReleaseOfAnotherKey() {
        let releases = hosted()
        app.source.serve(TestRelease.make(["index.html": bytes("<p>x</p>")], order: [2000], key: TestKey.rsa()))
        XCTAssertEqual(check(releases), .refused("its statement is not signed with the app's key"))
        XCTAssertNil(releases.nextFiles)
    }

    // The same download as the app's own updater, with its one retry when the release changes in the middle of it.
    func testTakesTheNewReleaseWhenTheBaseSwitchesInTheMiddleOfADownload() {
        let releases = hosted()
        let a = offer(2000)
        let b = TestRelease.make(["index.html": bytes("<p>3000</p>")], order: [3000], key: app.key, appId: nil)
        app.source.before = { [unowned self] asked in
            if asked == "index.html" && app.source.statement == a.statement { app.source.serve(b) }
        }
        XCTAssertEqual(check(releases), .ready(URL(fileURLWithPath: root + "/bundles/" + b.bundleId, isDirectory: true)))
        XCTAssertEqual(app.source.requests, [ReleaseStatement.file, "index.html", ReleaseStatement.file, "index.html"])
        XCTAssertTrue(releases.swap())
        XCTAssertEqual(index(releases.currentFiles), "<p>3000</p>")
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
        let third = TestRelease.make(["index.html": bytes("<p>3000</p>")], order: [3000], key: app.key, appId: nil)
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

    func testMakeRefusesANameOrAShellThatNamesNoBuildTime() {
        let settings = HostedReleaseSettings(base: "https://shell.example.com//", publicKey: app.key.pem)
        XCTAssertEqual(settings.base, "https://shell.example.com")
        let builtIn = URL(fileURLWithPath: app.builtInFiles)
        guard case let .failure(refusal) = HostedReleases.make(settings, builtInFiles: builtIn, name: "test-" + UUID().uuidString, appId: TestRelease.appId) else { return XCTFail("a shell without its manifest was taken") }
        XCTAssertEqual(refusal.reason, "HostedReleases needs a built shell, whose protobase.shell.json names its build time")
        app.write(app.builtInFiles + "/protobase.shell.json", bytes(#"{"protobase":"0.153.7","builtAt":1797381746589}"#))
        XCTAssertEqual(ShellManifest.builtInOrder(builtIn), "1797381746589,0")
        guard case .failure = HostedReleases.make(settings, builtInFiles: builtIn, name: "../x", appId: TestRelease.appId) else { return XCTFail("a name with a separator was taken") }
        guard case .success = HostedReleases.make(settings, builtInFiles: builtIn, name: "test-" + UUID().uuidString, appId: TestRelease.appId) else { return XCTFail("the settings were refused") }
        guard case let .failure(http) = HostedReleases.make(HostedReleaseSettings(base: "http://shell.example.com", publicKey: app.key.pem), builtInFiles: builtIn, name: "test-" + UUID().uuidString, appId: TestRelease.appId) else {
            return XCTFail("an http release base was taken")
        }
        XCTAssertEqual(http.reason, "plugins.LiveUpdate.releaseBase must be an https URL, or http to the device itself, in a Protobase app")
        // The shell release is always signed: a host gives the key, or no updater is made.
        guard case let .failure(unkeyed) = HostedReleases.make(HostedReleaseSettings(base: "https://shell.example.com", publicKey: ""), builtInFiles: builtIn, name: "test-" + UUID().uuidString, appId: TestRelease.appId) else {
            return XCTFail("settings without a key were taken")
        }
        XCTAssertEqual(unkeyed.reason, "plugins.LiveUpdate.publicKey must be an RSA public key in a Protobase app")
    }

    func testRefusesAnUnsignedShellRelease() {
        let releases = hosted()
        _ = app.release(["index.html": bytes("<p>2000</p>")], order: [2000], forApp: false, unsigned: true)
        XCTAssertEqual(check(releases), .refused("its statement is not signed with the app's key"))
        XCTAssertNil(releases.nextFiles)
    }
}

/** The host target end to end, over the network as a static site answers: its `release.json`, then its files, flat. */
final class HostedReleasesNetworkTests: XCTestCase {
    private let app = TestApp()
    private let base = "https://shell.example.com"
    private var root: String { app.root + "/hosted" }
    private var statementUrl: String { base + "/release.json?t=1800000000000" }

    override func setUp() {
        app.buildIn(["index.html": bytes("<p>own</p>")])
        StubProtocol.answers = [:]
        StubProtocol.requested = []
    }

    private func hosted() -> HostedReleases {
        HostedReleases(
            pins: app.hostPins, source: ReleaseFetch(base: base, configuration: stubbedConfiguration(), now: { testNow }),
            builtInFiles: URL(fileURLWithPath: app.builtInFiles), storage: .init(root: root, defaults: app.defaults))
    }

    // The address a static site serves `href` of `release` at, with its query.
    private func address(_ href: String, of release: TestRelease) -> String {
        let path = href.split(separator: "/").map { String($0).addingPercentEncoding(withAllowedCharacters: CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~"))! }
        return base + "/" + path.joined(separator: "/") + (href.hasPrefix("assets/") ? "" : "?h=" + Sha256.of(release.files[href]!))
    }

    // Serves `release` as a static site would.
    private func publish(_ release: TestRelease) {
        for href in release.files.keys { StubProtocol.answers[address(href, of: release)] = .ok(release.files[href]!) }
        StubProtocol.answers[statementUrl] = .ok(release.statement)
    }

    private func check(_ releases: HostedReleases) -> HostedCheck {
        let done = expectation(description: "check")
        var outcome: HostedCheck?
        releases.check {
            outcome = $0
            done.fulfill()
        }
        wait(for: [done], timeout: 20)
        return outcome!
    }

    private func index(_ folder: URL) -> String {
        String(decoding: try! Data(contentsOf: folder.appendingPathComponent("index.html")), as: UTF8.self)
    }

    func testTakesTheReleaseItsStatementNamesWithTheQueryEachRequestCarries() {
        let releases = hosted()
        let release = TestRelease.make(["index.html": bytes("<p>2000</p>"), "protobase.sw.js": bytes("sw"), "assets/a b.js": bytes("x")], order: [2000], key: app.key, appId: nil)
        publish(release)
        XCTAssertEqual(check(releases), .ready(URL(fileURLWithPath: root + "/bundles/" + release.bundleId, isDirectory: true)))
        XCTAssertEqual(StubProtocol.requested, [
            base + "/release.json?t=1800000000000",
            base + "/assets/a%20b.js",
            base + "/index.html?h=" + Sha256.of(bytes("<p>2000</p>")),
            base + "/protobase.sw.js?h=" + Sha256.of(bytes("sw")),
        ])
        XCTAssertTrue(releases.swap())
        XCTAssertEqual(index(releases.currentFiles), "<p>2000</p>")
        StubProtocol.requested = []
        XCTAssertEqual(check(releases), .unchanged)
        XCTAssertEqual(StubProtocol.requested, [statementUrl])
    }

    // A static host sends `index.html` on to `<base>/`, which is followed.
    func testFollowsAStaticHostsRedirectWithinTheBase() {
        let releases = hosted()
        let release = TestRelease.make(["index.html": bytes("<p>2000</p>")], order: [2000], key: app.key, appId: TestRelease.appId)
        publish(release)
        let query = "?h=" + Sha256.of(bytes("<p>2000</p>"))
        StubProtocol.answers[base + "/index.html" + query] = .redirect(base + "/" + query)
        StubProtocol.answers[base + "/" + query] = .ok(bytes("<p>2000</p>"))
        guard case .ready = check(releases) else { return XCTFail("a redirect within the base was refused") }
    }

    func testRefusesAReleaseOfAnotherAppOrAFileRedirectedOutOfTheBase() {
        let releases = hosted()
        publish(TestRelease.make(["index.html": bytes("<p>x</p>")], order: [2000], key: app.key, appId: "net.protobase.other"))
        XCTAssertEqual(check(releases), .refused("it is a release of another app"))
        let moved = TestRelease.make(["index.html": bytes("<p>y</p>")], order: [3000], key: app.key, appId: nil)
        publish(moved)
        StubProtocol.answers[address("index.html", of: moved)] = .redirect("https://attacker.example/index.html")
        StubProtocol.answers["https://attacker.example/index.html"] = .ok(bytes("<p>y</p>"))
        XCTAssertEqual(check(releases), .refused("the server answered 302 for index.html"))
        XCTAssertFalse(StubProtocol.requested.contains("https://attacker.example/index.html"))
        XCTAssertNil(releases.nextFiles)
    }

    func testNoStatementChangesNothing() {
        let releases = hosted()
        XCTAssertEqual(check(releases), .unchanged)
        XCTAssertEqual(StubProtocol.requested, [statementUrl])
    }
}
