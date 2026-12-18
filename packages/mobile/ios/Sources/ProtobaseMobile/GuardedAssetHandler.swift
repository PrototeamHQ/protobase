import Capacitor
import ObjectiveC
import WebKit

/**
 * Capacitor's asset handler with LocalFileGuard in front. WebKit holds the handler from the WebView's creation, before
 * any plugin loads, so `install` switches the live instance to this class, which adds no stored state; the guard and
 * the API origin are associated objects. One lock covers the check and the serving, and `setAssetPath`, so the base
 * path cannot change between them. Every request waits at PageGate while a fresh install's purge runs. The app's page
 * is served with its API origin (PageApiOrigin).
 */
final class GuardedAssetHandler: WebViewAssetHandler {
    private static var guardKey: UInt8 = 0
    private static var apiOriginKey: UInt8 = 0

    /** Guards `handler` with `fileGuard`; `apiOrigin`, `plugins.ProtobaseAuth.apiOrigin`, goes into the app's page. */
    static func install(on handler: WebViewAssetHandler, _ fileGuard: LocalFileGuard, apiOrigin: String?) {
        objc_setAssociatedObject(handler, &guardKey, fileGuard, .OBJC_ASSOCIATION_RETAIN)
        objc_setAssociatedObject(handler, &apiOriginKey, apiOrigin, .OBJC_ASSOCIATION_RETAIN)
        object_setClass(handler, GuardedAssetHandler.self)
    }

    private var fileGuard: LocalFileGuard {
        guard let fileGuard = objc_getAssociatedObject(self, &Self.guardKey) as? LocalFileGuard else { fatalError("GuardedAssetHandler has no LocalFileGuard") }
        return fileGuard
    }

    private var apiOrigin: String? {
        objc_getAssociatedObject(self, &Self.apiOriginKey) as? String
    }

    override func setAssetPath(_ assetPath: String) {
        let fileGuard = fileGuard
        fileGuard.withLock {
            fileGuard.basePath = assetPath
            super.setAssetPath(assetPath)
        }
    }

    override func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        PageGate.shared.whenOpen(ObjectIdentifier(urlSchemeTask)) { [self] in serve(webView, urlSchemeTask) }
    }

    // A request WebKit stops while it waits at the gate is never started.
    override func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {
        if PageGate.shared.cancel(ObjectIdentifier(urlSchemeTask)) { return }
        super.webView(webView, stop: urlSchemeTask)
    }

    private func serve(_ webView: WKWebView, _ urlSchemeTask: WKURLSchemeTask) {
        let fileGuard = fileGuard
        fileGuard.withLock {
            let path = urlSchemeTask.request.url?.path ?? ""
            if fileGuard.refuses(path: path) {
                forbid(urlSchemeTask)
                return
            }
            if let apiOrigin, PageApiOrigin.isPage(path: path, basePath: fileGuard.basePath) {
                return super.webView(webView, start: PageTask(urlSchemeTask, apiOrigin: apiOrigin))
            }
            super.webView(webView, start: urlSchemeTask)
        }
    }

    // An empty 403, as Android's LocalServerGuard answers.
    private func forbid(_ urlSchemeTask: WKURLSchemeTask) {
        let url = urlSchemeTask.request.url ?? URL(fileURLWithPath: "/")
        urlSchemeTask.didReceive(HTTPURLResponse(url: url, statusCode: 403, httpVersion: nil, headerFields: [:])!)
        urlSchemeTask.didReceive(Data())
        urlSchemeTask.didFinish()
    }
}
