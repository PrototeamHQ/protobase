import Foundation

/**
 * A downloaded file was not the one its manifest names: by its checksum or size. The release base may have switched
 * releases between its `release.json` and the file, so the guard tries once more from a fresh statement before it
 * refuses with `refused`.
 */
struct ReleaseChanged: Error {
    let refused: BundleRefused
}

/**
 * Downloads a release from its release base into a folder, in place of the stock downloader, which joins a manifest's
 * hrefs to its path unchecked and checks each file only against its own signature (LiveUpdate.swift,
 * downloadBundleFiles and verifyFile, of @capawesome/capacitor-live-update 8.7.1). First the statement, checked
 * against the id, the key when the app pins one, this app and the highest order the app downloaded, with every href of the manifest it
 * carries; then each file, hashed as it is written and refused unless it is the one the manifest names. A file the
 * running bundle has with the same checksum (OwnFiles) is copied from it and hashed again, so it is bound by its
 * content, never by its href. The folder keeps the statement and a copy of its manifest beside the files.
 */
struct ReleaseDownload {
    let source: ReleaseSource
    let key: ReleaseKey?
    let binary: ReleaseBinary

    /**
     * Fills the empty folder `dir` with the release of statement `statementBytes`, release `bundleId`, copying what
     * `own` has, and checks it as a whole: its order above the built-in files' `builtIn` and not below `highest`, the
     * highest the app downloaded. Returns its statement; throws ReleaseChanged when a fetched file is not the one its
     * manifest names.
     */
    func download(_ statementBytes: Data, bundleId: String, into dir: String, own: OwnFiles, builtIn: [Int64], highest: [Int64]) throws -> ReleaseStatement {
        let statement = try ReleaseStatement.verify(statementBytes, bundleId: bundleId, key: key)
        try binary.accept(statement)
        try ReleaseOrder.acceptDownload(statement.order, builtIn: builtIn, highest: highest)
        for item in statement.manifest.items {
            let target = dir + "/" + item.href
            try FileManager.default.createDirectory(atPath: (target as NSString).deletingLastPathComponent, withIntermediateDirectories: true)
            if let copy = own.path(item.checksum), (try? write(target, item) { sink in try LocalFile.stream(copy, item.href) { try sink.write($0) } }) == true {
                continue
            }
            unlink(target)
            let fetched: Bool
            do {
                fetched = try write(target, item) { sink in try source.fetch(item) { try sink.write($0) } }
            } catch is ReleaseTooLarge {
                throw ReleaseChanged(refused: BundleRefused("its \(item.href) is larger than its manifest says"))
            }
            if !fetched { throw ReleaseChanged(refused: BundleRefused("its \(item.href) is not the file its manifest names")) }
        }
        try LocalFile.create(dir + "/" + ReleaseStatement.file, statementBytes)
        try LocalFile.create(dir + "/" + ReleaseManifest.file, statement.manifest.encoded())
        return try BundleCheck.check(dir, bundleId: bundleId, key: key, binary: binary)
    }

    // Writes the new file `target` from `fill`; whether it is exactly the file `item` names.
    private func write(_ target: String, _ item: ReleaseManifest.Item, _ fill: (FileSink) throws -> Void) throws -> Bool {
        let sink = try FileSink(target, limit: item.size)
        try fill(sink)
        return try sink.finish() == item.checksum && sink.size == item.size
    }
}
