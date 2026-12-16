import Foundation

/** Where a download takes a release from: its statement, as the release base serves it now, and its files. */
protocol ReleaseSource {
    /** The release base's `release.json`, at most `ReleaseStatement.maxBytes`. */
    func fetchStatement() throws -> Data
    /** File `item` of the release, at most its size, in chunks; past it, ReleaseTooLarge. */
    func fetch(_ item: ReleaseManifest.Item, into sink: @escaping (Data) throws -> Void) throws
}

/** A release could not be fetched: the connection failed or timed out. */
struct ReleaseFetchFailed: Error {}

/** A file came larger than its limit, and was cut off there. */
struct ReleaseTooLarge: Error {}

/**
 * Fetches a release from its release base, flat under it (`releaseFilePath` in @protobase/schema), over a session of
 * its own, with no cache or cookies:
 *
 * - the statement as `<base>/release.json?t=<now in ms>`, so no cache answers with a stale one;
 * - a file under `assets/`, whose name is hashed, as `<base>/<href>`; any other as `<base>/<href>?h=<its checksum>`,
 *   so a cached copy is always the version the manifest names. Each segment of an href is percent-encoded but for RFC
 *   3986's unreserved characters.
 *
 * Only a 200 is an answer, and the transfer stops the moment it passes its limit. The statement, at most 1 MiB, has
 * 15 s in all; a file has 30 s without a byte and 10 minutes in all. A redirect is followed only within
 * the base, `<base>/`, as a static host sends `index.html` on to `<base>/`; every other is refused. Each byte is still
 * the statement's to vouch for. Blocks its caller, which must not be the main thread, until the file is in or refused.
 */
final class ReleaseFetch: ReleaseSource {
    private static let requestTimeout: TimeInterval = 30
    private static let resourceTimeout: TimeInterval = 600
    static let statementTimeout: TimeInterval = 15
    // RFC 3986's unreserved characters; every other byte of a segment is percent-encoded, a space as %20.
    private static let unreserved = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")

    private let base: String
    private let configuration: URLSessionConfiguration
    private let now: () -> Date

    init(base: String, configuration: URLSessionConfiguration = .ephemeral, now: @escaping () -> Date = Date.init) {
        self.base = base
        self.now = now
        configuration.urlCache = nil
        configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        configuration.timeoutIntervalForRequest = Self.requestTimeout
        configuration.timeoutIntervalForResource = Self.resourceTimeout
        self.configuration = configuration
    }

    /** The address of the statement, as of now. */
    func statementUrl() -> URL? {
        URL(string: base + "/" + ReleaseStatement.file + "?t=" + String(Int64((now().timeIntervalSince1970 * 1000).rounded(.down))))
    }

    /** The address of file `item`. */
    func url(_ item: ReleaseManifest.Item) -> URL? {
        let segments = item.href.split(separator: "/", omittingEmptySubsequences: false).map { String($0).addingPercentEncoding(withAllowedCharacters: Self.unreserved) }
        guard segments.allSatisfy({ $0 != nil }) else { return nil }
        let query = item.href.hasPrefix("assets/") ? "" : "?h=" + item.checksum
        return URL(string: base + "/" + segments.map { $0! }.joined(separator: "/") + query)
    }

    func fetchStatement() throws -> Data {
        guard let url = statementUrl() else { throw BundleRefused("its statement has no address") }
        var data = Data()
        do {
            try get(url, name: ReleaseStatement.file, limit: Int64(ReleaseStatement.maxBytes), timeout: Self.statementTimeout) { data.append($0) }
        } catch is ReleaseTooLarge {
            throw BundleRefused("its statement is too large")
        }
        return data
    }

    func fetch(_ item: ReleaseManifest.Item, into sink: @escaping (Data) throws -> Void) throws {
        guard let url = url(item) else { throw BundleRefused("its \(item.href) has no address") }
        try get(url, name: item.href, limit: item.size, into: sink)
    }

    // `timeout`, when given, bounds the request and the whole transfer alike.
    private func get(_ url: URL, name: String, limit: Int64, timeout: TimeInterval? = nil, into sink: @escaping (Data) throws -> Void) throws {
        let transfer = Transfer(name: name, limit: limit, within: base + "/", sink: sink)
        let queue = OperationQueue()
        queue.maxConcurrentOperationCount = 1
        var configuration = self.configuration
        if let timeout, let copy = configuration.copy() as? URLSessionConfiguration {
            copy.timeoutIntervalForRequest = timeout
            copy.timeoutIntervalForResource = timeout
            configuration = copy
        }
        let session = URLSession(configuration: configuration, delegate: transfer, delegateQueue: queue)
        session.dataTask(with: url).resume()
        transfer.done.wait()
        session.invalidateAndCancel()
        if let failure = transfer.failure { throw failure }
    }
}

/** One fetch's state, read and written only on its session's serial delegate queue until `done` is signalled. */
private final class Transfer: NSObject, URLSessionDataDelegate {
    let name: String
    let limit: Int64
    let within: String
    let sink: (Data) throws -> Void
    let done = DispatchSemaphore(value: 0)
    var received: Int64 = 0
    var failure: Error?

    init(name: String, limit: Int64, within: String, sink: @escaping (Data) throws -> Void) {
        self.name = name
        self.limit = limit
        self.within = within
        self.sink = sink
    }

    // A redirect is no answer unless it stays below `within`: otherwise the 3xx itself arrives as the response, which
    // is refused below.
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        guard let target = request.url?.standardized.absoluteString, target.hasPrefix(within) else { return completionHandler(nil) }
        completionHandler(request)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse, completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status == 200 { return completionHandler(.allow) }
        failure = BundleRefused("the server answered \(status) for \(name)")
        completionHandler(.cancel)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        if failure != nil { return }
        received += Int64(data.count)
        if received > limit {
            failure = ReleaseTooLarge()
            return dataTask.cancel()
        }
        do {
            try sink(data)
        } catch {
            failure = error
            dataTask.cancel()
        }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        if failure == nil && error != nil { failure = ReleaseFetchFailed() }
        done.signal()
    }
}
