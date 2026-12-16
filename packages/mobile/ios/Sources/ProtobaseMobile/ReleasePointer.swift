import Foundation

/** Where a check asks which release the binary should run, as `ReleasePointer` does. */
protocol ReleaseAsking {
    /** The answer, or nil when there was none. Blocks its caller, which must not be the main thread. */
    func answer() -> ReleaseAnswer?
}

/**
 * Asks a static site that serves the shell release which release app `appId` should run: `GET
 * <site>/apps/<appId>/release.json`, its pointer (`shellReleasePointer` in @protobase/schema), with no cookies or cache.
 * Anything but a 200 holding the answer, no network or the timeout is no answer. The answer is not signed: it only
 * names a release, whose statement the guard checks.
 */
struct ReleasePointer: ReleaseAsking {
    static let timeout: TimeInterval = 15
    private static let maxBytes = 64 * 1024
    // RFC 3986's unreserved characters, which an app id is made of.
    private static let unreserved = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")

    let url: URL

    /** The pointer of app `appId` on the site at `site`, or nil when they make no address. */
    init?(site: String, appId: String) {
        guard !appId.isEmpty, appId.unicodeScalars.allSatisfy(Self.unreserved.contains), !appId.hasPrefix("."), let url = URL(string: site + "/apps/" + appId + "/release.json") else { return nil }
        self.url = url
    }

    func answer() -> ReleaseAnswer? {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.urlCache = nil
        configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        configuration.timeoutIntervalForRequest = Self.timeout
        configuration.timeoutIntervalForResource = Self.timeout
        let session = URLSession(configuration: configuration)
        defer { session.invalidateAndCancel() }
        let done = DispatchSemaphore(value: 0)
        var answer: ReleaseAnswer?
        session.dataTask(with: url) { data, response, _ in
            defer { done.signal() }
            guard (response as? HTTPURLResponse)?.statusCode == 200, let data, data.count <= Self.maxBytes else { return }
            answer = ReleaseAnswer.parse(data)
        }.resume()
        done.wait()
        return answer
    }
}
