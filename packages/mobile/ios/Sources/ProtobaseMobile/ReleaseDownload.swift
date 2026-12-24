import Foundation

/**
 * Takes the release the app's release base serves (ReleaseBase), in place of the stock downloader, which joins a
 * manifest's hrefs to its path unchecked and checks each file only against its own signature (LiveUpdate.swift,
 * downloadBundleFiles and verifyFile, of @capawesome/capacitor-live-update 8.7.1). `statement()` fetches
 * `<base>/release.json` and checks it against the key and this binary; `fill` fetches each file of its manifest,
 * `<base>/<href>`, hashed as it is written and refused unless it is the one the manifest names. One file that is not
 * the one the manifest names refuses the whole release, which the app's next check takes again.
 */
struct ReleaseDownload {
    let source: ReleaseSource
    let key: ReleaseKey
    let binary: ReleaseBinary

    /** The statement of the release the base serves now, signed with the key, for this binary. */
    func statement() throws -> ReleaseStatement {
        var file = Data()
        let signature = try source.fetch(href: ReleaseStatement.file, limit: Int64(ReleaseStatement.maxBytes)) { file.append($0) }
        let statement = try ReleaseStatement.verify(file, signature: signature, key: key)
        try binary.accept(statement)
        return statement
    }

    /** Fills the empty folder `dir` with the release of `statement`, and checks it as a whole (BundleCheck). */
    func fill(_ dir: String, with statement: ReleaseStatement) throws {
        for item in statement.manifest.items {
            let target = dir + "/" + item.href
            try FileManager.default.createDirectory(atPath: (target as NSString).deletingLastPathComponent, withIntermediateDirectories: true)
            let sink = try FileSink(target, limit: item.size)
            try source.fetch(href: item.href, limit: item.size) { try sink.write($0) }
            if try sink.finish() != item.checksum || sink.size != item.size { throw BundleRefused("its \(item.href) is not the file its manifest names") }
        }
        try LocalFile.create(dir + "/" + ReleaseStatement.file, statement.bytes)
        try LocalFile.create(dir + "/" + ReleaseStatement.signatureFile, Data(statement.signature.utf8))
        _ = try BundleCheck.check(dir, bundleId: statement.id, key: key, binary: binary)
    }
}
