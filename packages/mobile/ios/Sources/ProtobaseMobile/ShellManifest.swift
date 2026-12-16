import Foundation

/** The manifest a built shell carries, `protobase.shell.json`, of which the guard reads when the shell was built. */
enum ShellManifest {
    static let file = "protobase.shell.json"
    private static let maxBytes = 64 * 1024

    /**
     * The order of the shell in `folder`, `[builtAt, 0]` as text, as a release of the same shell is ordered
     * (`releaseOrder` in @protobase/server), or nil when its manifest names no build time.
     */
    static func builtInOrder(_ folder: URL) -> String? {
        guard let data = try? LocalFile.read(folder.appendingPathComponent(file).path, limit: maxBytes, "the shell's manifest"),
              let builtAt = Json.integer((Json.parse(data) as? [String: Any])?["builtAt"]), builtAt > 0 else { return nil }
        return ReleaseOrder.format([builtAt, 0])
    }
}
