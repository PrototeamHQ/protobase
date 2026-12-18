package net.protobase.mobile;

/**
 * This binary: its app id and its native fingerprint, from the app's package and capacitor.config.json, beyond page
 * script and a live update. It takes a release only for itself.
 */
final class ReleaseBinary {

    final String appId;
    final String fingerprint;

    ReleaseBinary(String appId, String fingerprint) {
        this.appId = appId;
        this.fingerprint = fingerprint;
    }

    /** Refuses a release for another app, or for binaries of other native code. */
    void accept(ReleaseStatement statement) throws BundleRefused {
        if (!appId.equals(statement.appId)) throw new BundleRefused("it is a release of another app");
        if (!fingerprint.equals(statement.fingerprint)) throw new BundleRefused("it is a release for another binary");
    }
}
