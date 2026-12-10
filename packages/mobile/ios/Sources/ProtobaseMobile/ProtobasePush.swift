import Capacitor
import WebKit

/**
 * Gives the page Protobase's push provider, protobase-push-provider.js, which the shell finds at
 * window.protobasePushProvider: the WebView runs it before the page's own scripts, as it runs Capacitor's. `apns` answers
 * what the provider registers the app's APNs token with: the app's bundle id, the topic APNs sends to, and the APNs
 * environment its push entitlement names, which the CLI writes into capacitor.config.json beside it (`sandbox` for a
 * development build, `production` for a release), outside the app's web part.
 */
@objc(ProtobasePush)
public class ProtobasePush: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ProtobasePush"
    public let jsName = "ProtobasePush"
    public let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "apns", returnType: CAPPluginReturnPromise)]

    // The bridge loads plugins once the WebView exists and before any page script runs.
    override public func load() {
        guard let webView = bridge?.webView else { fatalError("ProtobasePush needs Capacitor's WebView") }
        guard let url = Bundle.module.url(forResource: "protobase-push-provider", withExtension: "js") else { fatalError("ProtobasePush was built without protobase-push-provider.js") }
        let source = try! String(contentsOf: url, encoding: .utf8)
        webView.configuration.userContentController.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }

    @objc func apns(_ call: CAPPluginCall) {
        guard let environment = getConfig().getString("environment"), ["sandbox", "production"].contains(environment) else {
            call.reject("The app was built without push")
            return
        }
        guard let appId = Bundle.main.bundleIdentifier else {
            call.reject("The app has no bundle id")
            return
        }
        call.resolve(["appId": appId, "environment": environment])
    }
}
