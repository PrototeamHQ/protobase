import Capacitor

/**
 * The live updater's `plugins.LiveUpdate` settings the guard checks, read with the stock plugin's own keys and defaults
 * (capacitor-live-update's LiveUpdatePlugin.swift, liveUpdateConfig), plus Protobase's `releaseBase`, `builtInOrder`
 * and `publicKey`, which an app whose releases are unsigned leaves out. They come from capacitor.config.json, which
 * ships in the binary outside the web part, beyond page script and a live update.
 */
struct LiveUpdateSettings {
    var autoUpdateStrategy: String?
    var autoDeleteBundles: Bool
    var autoBlockRolledBackBundles: Bool
    var readyTimeout: Int
    var releaseBase: String?
    var publicKey: String?
    var builtInOrder: String?
}

extension LiveUpdateSettings {
    init(_ config: PluginConfig) {
        self.init(
            autoUpdateStrategy: config.getString("autoUpdateStrategy", "none"),
            autoDeleteBundles: config.getBoolean("autoDeleteBundles", false),
            autoBlockRolledBackBundles: config.getBoolean("autoBlockRolledBackBundles", false),
            readyTimeout: config.getInt("readyTimeout", 0),
            releaseBase: config.getString("releaseBase"),
            publicKey: config.getString("publicKey"),
            builtInOrder: config.getString("builtInOrder"))
    }
}
