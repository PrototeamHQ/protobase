import Capacitor
import Foundation
import WebKit

/**
 * Tells the app's page its API origin, `plugins.ProtobaseAuth.apiOrigin`, beyond page script: as the page is served,
 * `<meta name="protobase-api-origin" content="<apiOrigin>">` goes in before its `</head>`, which the page reads
 * (packages/ui/src/app/page-api-origin.ts). Neither a server nor the CLI writes it into index.html, so the page, from the
 * binary's own files or a downloaded release, is served as built and checked, and only its served bytes change. A page
 * that names its API origin already, as an older bundle does, or has no `</head>` is served as it is.
 */
enum PageApiOrigin {
    private static let named = try! NSRegularExpression(pattern: #"<meta\b[^>]*\bname\s*=\s*["']?protobase-api-origin["'\s/>]"#, options: [.caseInsensitive])
    private static let headEnd = try! NSRegularExpression(pattern: #"</head\s*>"#, options: [.caseInsensitive])

    /** The page `html` with the meta of `apiOrigin`, or `html` itself when it needs none or cannot take one. */
    static func page(_ html: Data, apiOrigin: String?) -> Data {
        guard let apiOrigin, !apiOrigin.isEmpty, let text = String(data: html, encoding: .utf8) else { return html }
        let all = NSRange(text.startIndex..., in: text)
        if named.firstMatch(in: text, range: all) != nil { return html }
        guard let end = headEnd.firstMatch(in: text, range: all), let at = Range(end.range, in: text) else { return html }
        let meta = #"<meta name="protobase-api-origin" content=""# + escaped(apiOrigin) + #"">"#
        return Data((text[..<at.lowerBound] + meta + text[at.lowerBound...]).utf8)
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
