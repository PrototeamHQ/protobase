import Foundation

/** Where a download takes a release's files from, at most `limit` bytes, in chunks. */
protocol ReleaseSource {
    func fetch(bundleId: String, href: String, limit: Int64, into sink: @escaping (Data) throws -> Void) throws
}

/** A release could not be fetched: the connection failed or timed out. */
struct ReleaseFetchFailed: Error {}

/**
 * Where a release's files are: under an app's releases URL, `<releasesUrl>/<id>?href=<file>`, or on a static site that
 * serves a shell release, where `shellReleaseFile` puts them: a hashed asset at `<site>/<file>`, any other file at
 * `<site>/releases/<id>/<file>`.
 */
enum ReleaseLocation {
    case server(releasesUrl: String)
    case site(String)
}

/**
 * Fetches a release's file from the app's own releases URL, or its shell release's site, over a session of its own,
 * with no cache or cookies: only a 200 is an answer, and the transfer stops the moment it passes its limit. A releases
 * URL's redirect is never followed; a site's is, within the site alone, as a static host sends `index.html` on to its
 * folder. Each byte is still the manifest's to vouch for. Blocks its caller, which must not be the main thread, until
 * the file is in or refused.
 */
final class ReleaseFetch: ReleaseSource {
    private static let requestTimeout: TimeInterval = 30
    private static let resourceTimeout: TimeInterval = 600
    // RFC 3986's unreserved characters; every other byte of an href is percent-encoded, a space as %20.
    private static let unreserved = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")

    private let location: ReleaseLocation
    private let configuration: URLSessionConfiguration

    convenience init(releasesUrl: String, configuration: URLSessionConfiguration = .ephemeral) {
        self.init(location: .server(releasesUrl: releasesUrl), configuration: configuration)
    }

    init(location: ReleaseLocation, configuration: URLSessionConfiguration = .ephemeral) {
        self.location = location
        configuration.urlCache = nil
        configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        configuration.timeoutIntervalForRequest = Self.requestTimeout
        configuration.timeoutIntervalForResource = Self.resourceTimeout
        self.configuration = configuration
    }

    func url(bundleId: String, href: String) -> URL? {
        switch location {
        case let .server(releasesUrl):
            guard let query = href.addingPercentEncoding(withAllowedCharacters: Self.unreserved) else { return nil }
            return URL(string: releasesUrl + "/" + bundleId + "?href=" + query)
        case let .site(site):
            let path = href.hasPrefix("assets/") ? href : "releases/" + bundleId + "/" + href
            let segments = path.split(separator: "/", omittingEmptySubsequences: false).map { String($0).addingPercentEncoding(withAllowedCharacters: Self.unreserved) }
            guard segments.allSatisfy({ $0 != nil }) else { return nil }
            return URL(string: site + "/" + segments.map { $0! }.joined(separator: "/"))
        }
    }

    // The address a redirect may go on to: on the site, below its root; never from a releases URL.
    private var redirectsWithin: String? {
        if case let .site(site) = location { return site + "/" }
        return nil
    }

    func fetch(bundleId: String, href: String, limit: Int64, into sink: @escaping (Data) throws -> Void) throws {
        guard let url = url(bundleId: bundleId, href: href) else { throw BundleRefused("its \(href) has no address") }
        let transfer = Transfer(href: href, limit: limit, within: redirectsWithin, sink: sink)
        let queue = OperationQueue()
        queue.maxConcurrentOperationCount = 1
        let session = URLSession(configuration: configuration, delegate: transfer, delegateQueue: queue)
        session.dataTask(with: url).resume()
        transfer.done.wait()
        session.invalidateAndCancel()
        if let failure = transfer.failure { throw failure }
    }
}

/** One fetch's state, read and written only on its session's serial delegate queue until `done` is signalled. */
private final class Transfer: NSObject, URLSessionDataDelegate {
    let href: String
    let limit: Int64
    let within: String?
    let sink: (Data) throws -> Void
    let done = DispatchSemaphore(value: 0)
    var received: Int64 = 0
    var failure: Error?

    init(href: String, limit: Int64, within: String?, sink: @escaping (Data) throws -> Void) {
        self.href = href
        self.limit = limit
        self.within = within
        self.sink = sink
    }

    // A redirect is no answer unless it stays below `within`: with nil the 3xx itself arrives as the response, which is
    // refused below.
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        guard let within, let target = request.url?.standardized.absoluteString, target.hasPrefix(within) else { return completionHandler(nil) }
        completionHandler(request)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse, completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status == 200 { return completionHandler(.allow) }
        failure = BundleRefused("the server answered \(status) for \(href)")
        completionHandler(.cancel)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        if failure != nil { return }
        received += Int64(data.count)
        if received > limit {
            failure = BundleRefused("its \(href) is larger than \(limit) bytes")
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
