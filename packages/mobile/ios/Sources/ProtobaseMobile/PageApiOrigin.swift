import Capacitor
import Foundation
import WebKit

/**
 * Tells the app's page its API origin, `plugins.ProtobaseAuth.apiOrigin`, beyond page script: as the page is served,
 * `<meta name="protobase-api-origin" content="<apiOrigin>">` goes in, which the page reads
 * (packages/ui/src/app/page-api-origin.ts). Neither a server nor the CLI writes it into index.html, so the page, from the
 * binary's own files or a downloaded release, is served as built and checked, and only its served bytes change. The
 * meta goes in even when the page carries one already, so a page never names its own origin: the page refuses two.
 * It goes right after the page's leading `<!doctype html>` (any case), which checkAppPage in @protobase/server
 * requires, or at the very start of a page without one: before any page content, so nothing in the page, such as an
 * unclosed comment, can hide it. The parser opens the head for it there.
 */
enum PageApiOrigin {
    private static let doctype = Data("<!doctype html>".utf8)

    /** The page `html` with the meta of `apiOrigin`, or `html` itself without an origin. */
    static func page(_ html: Data, apiOrigin: String?) -> Data {
        guard let apiOrigin, !apiOrigin.isEmpty else { return html }
        // Over the page's bytes, so every other byte stays as it is, whatever the page's encoding.
        let at = html.startIndex + (startsWithDoctype(html) ? doctype.count : 0)
        let meta = Data((#"<meta name="protobase-api-origin" content=""# + escaped(apiOrigin) + #"">"#).utf8)
        return html[..<at] + meta + html[at...]
    }

    /** Whether `html` starts with `<!doctype html>`, in any case. */
    private static func startsWithDoctype(_ html: Data) -> Bool {
        let start = html.prefix(doctype.count)
        let lowered = start.map { $0 >= 0x41 && $0 <= 0x5a ? $0 + 0x20 : $0 }
        return start.count == doctype.count && lowered.elementsEqual(doctype)
    }

    /** `value` as a double-quoted attribute's text. */
    static func escaped(_ value: String) -> String {
        value.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "\"", with: "&quot;").replacingOccurrences(of: "'", with: "&#39;")
            .replacingOccurrences(of: "<", with: "&lt;").replacingOccurrences(of: ">", with: "&gt;")
    }

    /** Whether a request for `path` is answered with the app's page: the index.html Capacitor routes it to at `basePath`. */
    static func isPage(path: String, basePath: String) -> Bool {
        var router = CapacitorRouter()
        router.basePath = basePath
        return URL(fileURLWithPath: router.route(for: path)).standardized.path == URL(fileURLWithPath: basePath + "/index.html").standardized.path
    }
}

/**
 * Stands in for the task of a request for the app's page, which Capacitor's asset handler answers at once, in full:
 * it holds the answer until it is finished, then hands it on with the meta in a text/html page, its Content-Length
 * set to the new size. Anything else passes as it came.
 */
final class PageTask: NSObject, WKURLSchemeTask {
    private let task: WKURLSchemeTask
    private let apiOrigin: String?
    private var response: URLResponse?
    private var body = Data()

    init(_ task: WKURLSchemeTask, apiOrigin: String?) {
        self.task = task
        self.apiOrigin = apiOrigin
    }

    var request: URLRequest { task.request }

    func didReceive(_ response: URLResponse) {
        self.response = response
    }

    func didReceive(_ data: Data) {
        body.append(data)
    }

    func didFinish() {
        guard let response else { return task.didFinish() }
        guard let http = response as? HTTPURLResponse, http.statusCode == 200, (http.mimeType ?? "").lowercased() == "text/html", let url = http.url else {
            task.didReceive(response)
            task.didReceive(body)
            return task.didFinish()
        }
        let page = PageApiOrigin.page(body, apiOrigin: apiOrigin)
        var headers: [String: String] = [:]
        for (name, value) in http.allHeaderFields {
            guard let name = name as? String, let value = value as? String else { continue }
            headers[name] = name.caseInsensitiveCompare("Content-Length") == .orderedSame ? String(page.count) : value
        }
        task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: headers) ?? response)
        task.didReceive(page)
        task.didFinish()
    }

    func didFailWithError(_ error: Error) {
        task.didFailWithError(error)
    }
}
