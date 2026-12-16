import Foundation

/**
 * A release base, under which a release's `release.json` and files are, flat (ReleaseFetch): https, or http to the
 * device itself, where no one sits on the path; a bare origin and path.
 */
enum ReleaseBase {
    private static let loopbackHosts: Set<String> = ["localhost", "127.0.0.1", "::1", "[::1]"]

    static func isAllowed(_ text: String?) -> Bool {
        guard let text, let parts = URLComponents(string: text), let host = parts.host, !host.isEmpty else { return false }
        if parts.user != nil || parts.password != nil || parts.query != nil || parts.fragment != nil { return false }
        if parts.scheme == "https" { return true }
        return parts.scheme == "http" && loopbackHosts.contains(host)
    }
}
