import Capacitor
import Foundation
import WebKit

/**
 * Tells the app's page its API origin, `plugins.ProtobaseAuth.apiOrigin`, beyond page script: as the page is served,
 * `<meta name="protobase-api-origin" content="<apiOrigin>">` goes in, which the page reads
 * (packages/ui/src/app/page-api-origin.ts). Neither a server nor the CLI writes it into index.html, so the page, from the
 * binary's own files or a downloaded release, is served as built and checked, and only its served bytes change. The
 * meta goes in even when the page carries one already, so a page never names its own origin: the page refuses two.
 * It goes right after the head's start tag of a page that starts `<!doctype html>`, an optional `<html>` tag,
 * `<head>`, with only whitespace and plain attributes between them (apiOriginMetaOffset in @protobase/server, which
 * refuses any other page): inside the page's own head, keeping its attributes, and before anything the page holds, so
 * no comment can hide it. Any other page gets it at its very start, before anything it holds too.
 */
enum PageApiOrigin {
    private static let space = "[ \\t\\n\\f\\r]"
    private static let attribute = space + #"+[^ \t\n\f\r"'<>/=]+(?:"# + space + "*=" + space + #"*(?:"[^"]*"|'[^']*'|[^ \t\n\f\r"'=<>`]+))?"#
    private static let pageStart = try! NSRegularExpression(
        pattern: "^<!doctype html>" + space + "*(?:<html(?:" + attribute + ")*" + space + "*>" + space + "*)?<head(?:" + attribute + ")*" + space + "*>",
        options: [.caseInsensitive]
    )

    /** The page `html` with the meta of `apiOrigin`, or `html` itself without an origin. */
    static func page(_ html: Data, apiOrigin: String?) -> Data {
        guard let apiOrigin, !apiOrigin.isEmpty else { return html }
        // Over the page's bytes, so every other byte stays as it is, whatever the page's encoding.
        let at = html.startIndex + metaOffset(html)
        let meta = Data((#"<meta name="protobase-api-origin" content=""# + escaped(apiOrigin) + #"">"#).utf8)
        return html[..<at] + meta + html[at...]
    }

    /** The byte offset right after the head's start tag, or 0 when `html` does not start as `pageStart` says. */
    private static func metaOffset(_ html: Data) -> Int {
        // ISO-8859-1 maps each byte to one UTF-16 unit, so the match's range is a byte range.
        guard let text = String(data: html, encoding: .isoLatin1),
              let start = pageStart.firstMatch(in: text, options: [.anchored], range: NSRange(location: 0, length: (text as NSString).length)) else { return 0 }
        return start.range.length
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
