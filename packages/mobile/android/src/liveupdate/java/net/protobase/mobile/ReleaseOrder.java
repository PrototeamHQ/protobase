package net.protobase.mobile;

import java.util.regex.Pattern;

/** Release orders: when a release was built, in ms. Kept as text such as `1800000000000`. */
final class ReleaseOrder {

    /** No order: below every release, the highest order downloaded before the app downloaded any. */
    static final long NONE = 0;

    /** The highest order the guard takes, the most that fits the 18 digits it keeps the highest order downloaded in. */
    static final long MAX = 999_999_999_999_999_999L;

    // An order the CLI or the guard writes: up to 18 digits, so it never overflows a long.
    private static final Pattern TEXT = Pattern.compile("[0-9]{1,18}");

    private ReleaseOrder() {}

    /**
     * Refuses a bundle of order `next` as the next bundle unless it is above the running one's, `current`, and not below
     * the highest order the app downloaded, `highest`.
     */
    static void acceptNext(long next, long current, long highest) throws BundleRefused {
        if (next <= current) throw new BundleRefused("it is not newer than the bundle the app runs");
        if (next < highest) throw new BundleRefused("it is older than a release the app downloaded");
    }

    /**
     * Refuses to download a release of order `order` unless it is above the app's built-in files, `builtIn`, and not
     * below the highest order the app downloaded, `highest`.
     */
    static void acceptDownload(long order, long builtIn, long highest) throws BundleRefused {
        if (order <= builtIn) throw new BundleRefused("it is not newer than the app's built-in files");
        if (order < highest) throw new BundleRefused("it is older than a release the app downloaded");
    }

    /**
     * The order the CLI wrote, `plugins.LiveUpdate.builtInOrder`, or -1 when it is missing, malformed or no order above
     * none, so the guard never runs with a floor of 0.
     */
    static long parseBuiltIn(String text) {
        if (text == null || !TEXT.matcher(text).matches()) return -1;
        long order = Long.parseLong(text);
        return order > NONE ? order : -1;
    }

    /**
     * The highest order the app downloaded, as the guard keeps it in `text`, NONE before it downloaded any. A value it
     * cannot read refuses every release rather than counting as none, which would drop the floor.
     */
    static long parseHighest(String text) throws BundleRefused {
        if (text == null) return NONE;
        if (!TEXT.matcher(text).matches()) throw new BundleRefused("the highest order the app downloaded cannot be read");
        return Long.parseLong(text);
    }
}
