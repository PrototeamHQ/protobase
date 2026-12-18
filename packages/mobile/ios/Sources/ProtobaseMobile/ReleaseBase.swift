import Foundation

/**
 * The app's release base, `plugins.LiveUpdate.releaseBase`: its own origin, such as `https://shop.example.com`, which
 * serves its release's statement at `<base>/release.json` and each of the release's files at its own path under it.
 * https, or http to the device itself, where no one sits on the path; a bare origin and path.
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
