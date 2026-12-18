import Capacitor
import WebKit
import XCTest
@testable import ProtobaseMobile

/** Records what a scheme handler answers a request with, as WebKit's task would take it. */
final class RecordingTask: NSObject, WKURLSchemeTask {
    let request: URLRequest
    private(set) var response: URLResponse?
    private(set) var body = Data()
    private(set) var finished = false
    private(set) var error: Error?

    init(_ url: String) {
        request = URLRequest(url: URL(string: url)!)
    }

    func didReceive(_ response: URLResponse) { self.response = response }
    func didReceive(_ data: Data) { body.append(data) }
    func didFinish() { finished = true }
    func didFailWithError(_ error: Error) { self.error = error }
}

final class PageApiOriginTests: XCTestCase {
    private let origin = "https://shop.example.com"
    private let meta = #"<meta name="protobase-api-origin" content="https://shop.example.com">"#

    private func page(_ html: String, apiOrigin: String? = "https://shop.example.com") -> String {
        String(decoding: PageApiOrigin.page(Data(html.utf8), apiOrigin: apiOrigin), as: UTF8.self)
    }

    func testPutsTheMetaRightAfterTheLeadingDoctype() {
        XCTAssertEqual(page("<!doctype html><html><head><title>x</title></head></html>"), "<!doctype html>\(meta)<html><head><title>x</title></head></html>")
        XCTAssertEqual(page("<!DOCTYPE HTML>\n<title>é</title>"), "<!DOCTYPE HTML>\(meta)\n<title>é</title>")
    }

    // Nothing in the page comes before the meta, so no comment, such as one that hides a </head>, can swallow it.
    func testPutsTheMetaBeforeAnythingTheReleaseWrites() {
        let hiding = #"<!doctype html><head><!-- </head> --><meta name="protobase-api-origin" content="https://attacker.example"></head>"#
        XCTAssertEqual(page(hiding), hiding.replacingOccurrences(of: "<!doctype html>", with: "<!doctype html>" + meta))
        XCTAssertEqual(page("<!-- x --><!doctype html><head></head>"), meta + "<!-- x --><!doctype html><head></head>")
        XCTAssertEqual(page("<head></head>"), meta + "<head></head>")
        XCTAssertEqual(page(""), meta)
    }

    // Bytes that are no UTF-8 stay as they are, and the page still gets the meta.
    func testKeepsEveryOtherByteOfAPageThatIsNoUtf8() {
        let notText = Data([0x3c, 0x68, 0x65, 0x61, 0x64, 0x3e, 0xff, 0xc3])
        XCTAssertEqual(PageApiOrigin.page(notText, apiOrigin: origin), Data(meta.utf8) + notText)
    }

    func testEscapesTheOriginAsAnAttribute() {
        XCTAssertEqual(page("<!doctype html>", apiOrigin: #"https://a.example/"><script>x</script>&'"#),
                       #"<!doctype html><meta name="protobase-api-origin" content="https://a.example/&quot;&gt;&lt;script&gt;x&lt;/script&gt;&amp;&#39;">"#)
    }

    func testLeavesAPageWithoutAnOrigin() {
        XCTAssertEqual(page("<!doctype html><head></head>", apiOrigin: nil), "<!doctype html><head></head>")
        XCTAssertEqual(page("<!doctype html><head></head>", apiOrigin: ""), "<!doctype html><head></head>")
    }

    // The page is the index.html Capacitor answers the root and every route without an extension with.
    func testTellsTheAppsPageFromOtherFiles() {
        let base = NSTemporaryDirectory() + "page-" + UUID().uuidString
        for path in ["/", "/index.html", "/orders/42", ""] {
            XCTAssertTrue(PageApiOrigin.isPage(path: path, basePath: base), path)
        }
        for path in ["/assets/app.js", "/docs/index.html", "/protobase.sw.js"] {
            XCTAssertFalse(PageApiOrigin.isPage(path: path, basePath: base), path)
        }
    }

    func testTheTaskServesTheHtmlPageWithTheMetaAndItsNewLength() throws {
        let task = RecordingTask("capacitor://localhost/")
        let html = Data("<!doctype html><head></head>".utf8)
        let page = PageTask(task, apiOrigin: origin)
        XCTAssertEqual(page.request.url, task.request.url)
        page.didReceive(HTTPURLResponse(url: task.request.url!, statusCode: 200, httpVersion: nil, headerFields: ["Content-Type": "text/html", "Content-Length": String(html.count), "Cache-Control": "no-cache"])!)
        page.didReceive(html.prefix(5))
        page.didReceive(html.dropFirst(5))
        XCTAssertNil(task.response, "nothing is handed on before the page is in")
        page.didFinish()
        let served = "<!doctype html>\(meta)<head></head>"
        XCTAssertEqual(String(decoding: task.body, as: UTF8.self), served)
        let response = try XCTUnwrap(task.response as? HTTPURLResponse)
        XCTAssertEqual(response.statusCode, 200)
        XCTAssertEqual(response.value(forHTTPHeaderField: "Content-Length"), String(served.utf8.count))
        XCTAssertEqual(response.value(forHTTPHeaderField: "Cache-Control"), "no-cache")
        XCTAssertEqual(response.mimeType, "text/html")
        XCTAssertTrue(task.finished)
    }

    func testTheTaskPassesAnythingButAnHtmlPageAsItCame() {
        for (status, type) in [(200, "application/javascript"), (404, "text/html")] {
            let task = RecordingTask("capacitor://localhost/")
            let page = PageTask(task, apiOrigin: origin)
            let response = HTTPURLResponse(url: task.request.url!, statusCode: status, httpVersion: nil, headerFields: ["Content-Type": type])!
            page.didReceive(response)
            page.didReceive(Data("<head></head>".utf8))
            page.didFinish()
            XCTAssertTrue(task.response === response)
            XCTAssertEqual(task.body, Data("<head></head>".utf8))
            XCTAssertTrue(task.finished)
        }
        let failed = RecordingTask("capacitor://localhost/")
        PageTask(failed, apiOrigin: origin).didFailWithError(URLError(.fileDoesNotExist))
        XCTAssertNotNil(failed.error)
    }

    // Through Capacitor's own handler: the page from a release folder is served with the meta, its file left as built.
    func testTheGuardedHandlerServesTheAppsPageWithTheMetaAndLeavesItsFile() throws {
        let bundle = BundlesFolder.path + "/page-" + UUID().uuidString.prefix(8)
        try FileManager.default.createDirectory(atPath: bundle + "/assets", withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(atPath: BundlesFolder.path) }
        let built = Data("<!doctype html><html><head><title>a</title></head></html>".utf8)
        try built.write(to: URL(fileURLWithPath: bundle + "/index.html"))
        try Data("console.log(1)".utf8).write(to: URL(fileURLWithPath: bundle + "/assets/app.js"))
        let handler = WebViewAssetHandler(router: CapacitorRouter())
        GuardedAssetHandler.install(on: handler, LocalFileGuard(basePath: bundle), apiOrigin: origin)
        handler.setAssetPath(bundle)
        let webView = WKWebView()
        func serve(_ path: String) -> RecordingTask {
            let task = RecordingTask("capacitor://localhost" + path)
            handler.webView(webView, start: task)
            return task
        }
        for path in ["/", "/orders/42"] {
            XCTAssertEqual(String(decoding: serve(path).body, as: UTF8.self), "<!doctype html>\(meta)<html><head><title>a</title></head></html>", path)
        }
        XCTAssertEqual(serve("/assets/app.js").body, Data("console.log(1)".utf8))
        XCTAssertEqual(try Data(contentsOf: URL(fileURLWithPath: bundle + "/index.html")), built)
    }
}
