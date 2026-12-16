package net.protobase.mobile;

/**
 * This binary: its app id, from the app's package, beyond page script and a live update. It takes a release only for
 * itself: one whose statement names another app is refused, and one that names none, as Protobase's shell release for
 * every host app, is taken.
 */
final class ReleaseBinary {

    final String appId;

    ReleaseBinary(String appId) {
        this.appId = appId;
    }

    /** Refuses a release whose statement names another app. */
    void accept(ReleaseStatement statement) throws BundleRefused {
        if (statement.appId != null && !statement.appId.equals(appId)) throw new BundleRefused("it is a release of another app");
    }
}
