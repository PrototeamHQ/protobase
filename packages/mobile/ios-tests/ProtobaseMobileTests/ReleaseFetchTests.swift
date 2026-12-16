import XCTest
@testable import ProtobaseMobile

/** Answers the session's requests as the test sets, and records every URL asked for. */
final class StubProtocol: URLProtocol {
    enum Answer {
        case ok(Data)
        case status(Int)
        case redirect(String)
        /** A body that never ends. */
        case endless
    }

    static var answers: [String: Answer] = [:]
    static var requested: [String] = []
    private var stopped = false

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        let url = request.url!
        Self.requested.append(url.absoluteString)
        let respond = { (status: Int, headers: [String: String]) in
            HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers)!
        }
        switch Self.answers[url.absoluteString] ?? .status(404) {
        case .ok(let data):
            client?.urlProtocol(self, didReceive: respond(200, [:]), cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: data)
            client?.urlProtocolDidFinishLoading(self)
        case .status(let status):
            client?.urlProtocol(self, didReceive: respond(status, [:]), cacheStoragePolicy: .notAllowed)
            client?.urlProtocolDidFinishLoading(self)
        case .redirect(let location):
            let response = respond(302, ["Location": location])
            client?.urlProtocol(self, wasRedirectedTo: URLRequest(url: URL(string: location)!), redirectResponse: response)
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocolDidFinishLoading(self)
        case .endless:
            client?.urlProtocol(self, didReceive: respond(200, [:]), cacheStoragePolicy: .notAllowed)
            DispatchQueue.global().async {
                // Bounded so a broken guard fails the test rather than hanging it.
                for _ in 0..<10_000 where !self.stopped {
                    self.client?.urlProtocol(self, didLoad: Data(count: 64 * 1024))
                }
            }
        }
    }

    override func stopLoading() {
        stopped = true
    }
}

/** A session configuration whose requests StubProtocol answers. */
func stubbedConfiguration() -> URLSessionConfiguration {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.protocolClasses = [StubProtocol.self]
    return configuration
}

/** A clock for a test: 1 800 000 000 000 ms after the epoch. */
let testNow = Date(timeIntervalSince1970: 1_800_000_000)

final class ReleaseFetchTests: XCTestCase {
    private let base = "https://shell.example.com/api/mobile"
    private var statementUrl: String { base + "/release.json?t=1800000000000" }

    private func item(_ href: String, _ content: Data) -> ReleaseManifest.Item {
        ReleaseManifest.Item(href: href, checksum: Sha256.of(content), size: Int64(content.count))
    }

    private func source() -> ReleaseFetch {
        ReleaseFetch(base: base, configuration: stubbedConfiguration(), now: { testNow })
    }

    // Runs `body` off the main thread, as the guard does, and waits for it.
    private func offMain<T>(_ body: @escaping () -> T) -> T {
        var result: T?
        let done = expectation(description: "fetched")
        DispatchQueue.global().async {
            result = body()
            done.fulfill()
        }
        wait(for: [done], timeout: 20)
        return result!
    }

    private func fetch(_ item: ReleaseManifest.Item) -> (data: Data, refusal: String?) {
        let source = source()
        return offMain {
            var data = Data()
            let reason = refusal { try source.fetch(item) { data.append($0) } }
            return (data, reason)
        }
    }

    private func fetchStatement() -> (data: Data?, refusal: String?) {
        let source = source()
        return offMain {
            var data: Data?
            let reason = refusal { data = try source.fetchStatement() }
            return (data, reason)
        }
    }

    override func setUp() {
        StubProtocol.answers = [:]
        StubProtocol.requested = []
    }

    // Cache busting: the statement with the time, a file outside assets/ with its checksum, a hashed asset as it is.
    func testFetchesTheStatementAndEachFileFlatUnderTheBaseWithItsQuery() {
        let page = item("index.html", bytes("<p>1</p>"))
        let worker = item("protobase.sw.js", bytes("sw"))
        let asset = item("assets/app.js", bytes("asset"))
        StubProtocol.answers[statementUrl] = .ok(bytes("statement"))
        StubProtocol.answers[base + "/index.html?h=" + page.checksum] = .ok(bytes("<p>1</p>"))
        StubProtocol.answers[base + "/protobase.sw.js?h=" + worker.checksum] = .ok(bytes("sw"))
        StubProtocol.answers[base + "/assets/app.js"] = .ok(bytes("asset"))
        XCTAssertEqual(fetchStatement().data, bytes("statement"))
        XCTAssertEqual(fetch(page).data, bytes("<p>1</p>"))
        XCTAssertEqual(fetch(worker).data, bytes("sw"))
        XCTAssertEqual(fetch(asset).data, bytes("asset"))
        XCTAssertEqual(StubProtocol.requested, [statementUrl, base + "/index.html?h=" + page.checksum, base + "/protobase.sw.js?h=" + worker.checksum, base + "/assets/app.js"])
    }

    func testAsksForTheStatementAtTheTimeOfEachFetch() {
        var now = Date(timeIntervalSince1970: 1_800_000_000.1239)
        let source = ReleaseFetch(base: base, now: { now })
        XCTAssertEqual(source.statementUrl()?.absoluteString, base + "/release.json?t=1800000000123")
        now = Date(timeIntervalSince1970: 1_800_000_001)
        XCTAssertEqual(source.statementUrl()?.absoluteString, base + "/release.json?t=1800000001000")
    }

    // Each segment keeps only RFC 3986's unreserved characters, as `releaseFilePath` encodes it.
    func testPercentEncodesEachSegmentOfTheHref() {
        let source = source()
        let cases = [
            "assets/a b?#&.js": "assets/a%20b%3F%23%26.js",
            "assets/ü.js": "assets/%C3%BC.js",
            "assets/a+b/c%d=e;f.txt": "assets/a%2Bb/c%25d%3De%3Bf.txt",
            "assets/A-z_0.9~/x": "assets/A-z_0.9~/x",
        ]
        for (href, path) in cases {
            XCTAssertEqual(source.url(item(href, bytes("x")))?.absoluteString, base + "/" + path, href)
        }
        let page = item("sub dir/a?b.html", bytes("x"))
        XCTAssertEqual(source.url(page)?.absoluteString, base + "/sub%20dir/a%3Fb.html?h=" + page.checksum)
        StubProtocol.answers[base + "/assets/a%20b%3F%23%26.js"] = .ok(bytes("x"))
        let result = fetch(item("assets/a b?#&.js", bytes("x")))
        XCTAssertNil(result.refusal)
        XCTAssertEqual(result.data, bytes("x"))
    }

    // A static host sends `index.html` on to `<base>/`: followed within the base, never out of it.
    func testFollowsARedirectOnlyWithinTheBase() {
        let page = item("index.html", bytes("page"))
        StubProtocol.answers[base + "/index.html?h=" + page.checksum] = .redirect(base + "/?h=" + page.checksum)
        StubProtocol.answers[base + "/?h=" + page.checksum] = .ok(bytes("page"))
        let within = fetch(page)
        XCTAssertNil(within.refusal)
        XCTAssertEqual(within.data, bytes("page"))
        let worker = item("protobase.sw.js", bytes("sw"))
        let outside = [
            "https://attacker.example/api/mobile/protobase.sw.js",
            "https://shell.example.com.attacker.example/api/mobile/protobase.sw.js",
            "http://shell.example.com/api/mobile/protobase.sw.js",
            "https://shell.example.com/api/mobilex/protobase.sw.js",
            base + "/../protobase.sw.js",
            "https://shell.example.com/protobase.sw.js",
        ]
        for target in outside {
            StubProtocol.requested = []
            StubProtocol.answers[base + "/protobase.sw.js?h=" + worker.checksum] = .redirect(target)
            StubProtocol.answers[target] = .ok(bytes("sw"))
            let result = fetch(worker)
            XCTAssertEqual(result.refusal, "the server answered 302 for protobase.sw.js", target)
            XCTAssertTrue(result.data.isEmpty, target)
            XCTAssertEqual(StubProtocol.requested, [base + "/protobase.sw.js?h=" + worker.checksum], target)
        }
        StubProtocol.requested = []
        StubProtocol.answers[statementUrl] = .redirect("https://attacker.example/release.json")
        XCTAssertEqual(fetchStatement().refusal, "the server answered 302 for release.json")
        XCTAssertEqual(StubProtocol.requested, [statementUrl])
    }

    func testRefusesAnyAnswerButA200() {
        let page = item("index.html", bytes("x"))
        StubProtocol.answers[base + "/index.html?h=" + page.checksum] = .status(404)
        XCTAssertEqual(fetch(page).refusal, "the server answered 404 for index.html")
        XCTAssertEqual(fetchStatement().refusal, "the server answered 404 for release.json")
    }

    // Security case 11: a body larger than its limit, or one without end, is cut off at the limit.
    func testCutsOffABodyLargerThanItsLimit() {
        let small = item("assets/a.js", Data(count: 1024))
        StubProtocol.answers[base + "/assets/a.js"] = .ok(Data(count: 1025))
        let large = fetch(small)
        XCTAssertEqual(large.refusal, "unexpected ReleaseTooLarge")
        XCTAssertTrue(large.data.isEmpty)
        let big = item("assets/b.js", Data(count: 1024 * 1024))
        StubProtocol.answers[base + "/assets/b.js"] = .endless
        let endless = fetch(big)
        XCTAssertEqual(endless.refusal, "unexpected ReleaseTooLarge")
        XCTAssertLessThanOrEqual(endless.data.count, 1024 * 1024)
        StubProtocol.answers[statementUrl] = .endless
        XCTAssertEqual(fetchStatement().refusal, "its statement is too large")
    }
}
