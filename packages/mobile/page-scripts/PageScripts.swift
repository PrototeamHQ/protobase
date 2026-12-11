import Foundation

/**
 * The scripts Protobase's plugins run in the page before its own, kept once for iOS and Android in assets/public: the
 * Android app takes them from there as assets, and this package builds them in as resources.
 */
public enum PageScripts {
    /** The text of `name`.js. */
    public static func source(_ name: String) -> String {
        guard let url = Bundle.module.url(forResource: name, withExtension: "js") else { fatalError("ProtobaseMobile was built without \(name).js") }
        return try! String(contentsOf: url, encoding: .utf8)
    }
}
