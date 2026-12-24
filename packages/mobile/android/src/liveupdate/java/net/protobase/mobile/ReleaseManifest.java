package net.protobase.mobile;

import java.io.File;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * A release's manifest, which its signed statement holds (ReleaseStatement): every file by `href`, with its sha256 and
 * size. Each href is checked as the very string the guard joins to a folder, before any file of it is read or written.
 */
final class ReleaseManifest {

    static final int MAX_FILES = 10_000;
    static final long MAX_FILE_BYTES = 64L * 1024 * 1024;
    static final long MAX_TOTAL_BYTES = 256L * 1024 * 1024;
    private static final int MAX_HREF = 1024;

    static final class Item {

        final String href;
        final String checksum;
        final long size;

        Item(String href, String checksum, long size) {
            this.href = href;
            this.checksum = checksum;
            this.size = size;
        }
    }

    final List<Item> items;

    private ReleaseManifest(List<Item> items) {
        this.items = Collections.unmodifiableList(items);
    }

    /** The manifest `array` lists, each href a plain relative path other than the statement's. */
    static ReleaseManifest of(JSONArray array) throws BundleRefused {
        try {
            if (array.length() > MAX_FILES) throw new BundleRefused("its manifest lists too many files");
            List<Item> items = new ArrayList<>();
            Set<String> hrefs = new HashSet<>();
            long total = 0;
            for (int i = 0; i < array.length(); i++) {
                Item item = item(array.getJSONObject(i));
                if (!hrefs.add(item.href)) throw new BundleRefused("its manifest lists " + item.href + " twice");
                total += item.size;
                if (total > MAX_TOTAL_BYTES) throw new BundleRefused("its files are too large");
                items.add(item);
            }
            return new ReleaseManifest(items);
        } catch (JSONException e) {
            throw new BundleRefused("its manifest is malformed");
        }
    }

    /** Refuses the manifest when an href names a file outside `dir` once links are resolved. */
    void checkInside(File dir) throws BundleRefused {
        for (Item item : items) {
            if (!BundlesFolder.contains(dir, new File(dir, item.href))) throw new BundleRefused("its manifest names a file outside its folder");
        }
    }

    private static Item item(JSONObject entry) throws JSONException, BundleRefused {
        if (entry.length() != 3) throw new BundleRefused("its manifest has an entry that is not an href, checksum and size");
        Object href = entry.get("href");
        Object checksum = entry.get("checksum");
        Object size = entry.get("sizeInBytes");
        if (!(href instanceof String) || !isRelativePath((String) href) || isReserved((String) href)) {
            throw new BundleRefused("its manifest names a file outside its folder");
        }
        if (!(checksum instanceof String) || !Hex.isHex((String) checksum, 64)) throw new BundleRefused("its manifest names no checksum for " + href);
        if (!(size instanceof Integer || size instanceof Long) || ((Number) size).longValue() < 0 || ((Number) size).longValue() > MAX_FILE_BYTES) {
            throw new BundleRefused("its manifest names no size for " + href);
        }
        return new Item((String) href, (String) checksum, ((Number) size).longValue());
    }

    private static boolean isReserved(String href) {
        int slash = href.indexOf('/');
        String top = slash < 0 ? href : href.substring(0, slash);
        return top.equalsIgnoreCase(ReleaseStatement.FILE) || top.equalsIgnoreCase(ReleaseStatement.SIGNATURE_FILE);
    }

    // Path components joined by `/`: none empty, `.` or `..`, and no `\` or NUL, so neither an absolute path nor one
    // that climbs, nor one another platform reads otherwise.
    static boolean isRelativePath(String href) {
        if (href.isEmpty() || href.length() > MAX_HREF || href.indexOf('\\') >= 0 || href.indexOf('\0') >= 0) return false;
        for (String part : href.split("/", -1)) {
            if (part.isEmpty() || part.equals(".") || part.equals("..")) return false;
        }
        return true;
    }
}
