import { createPublicKey, verify, type KeyObject } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { isReleaseSignature, releaseSignatureEncoding, releaseSignatureFile, releaseSignatureHeader, releaseStatementContext, releaseStatementFile, type ReleaseBinding } from '@protobase/schema/internal'
import { appPageProblem, composeRelease, nativeFingerprint, releaseManifest, type ReleaseFile } from '@protobase/server/mobile-release'

/**
 * The app id every shell release is bound to: one release serves every host app, which passes this id to
 * `HostedReleases` in place of its own (docs/website/src/content/docs/guides/mobile-app.md#in-a-host-apps-own-views).
 */
export const shellReleaseAppId = 'net.protobase.shell'

/** The public key pinned for publishing Protobase's own shell. */
export const readShellReleasePublicKey = async () => createPublicKey(await readFile(new URL('./public-key.pem', import.meta.url)))

// The shell's manifest beside its files, which names the native packages it runs on.
const shellManifest = 'protobase.shell.json'

const isVersions = (value: unknown): value is Record<string, string> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && Object.values(value).every((item) => typeof item === 'string')

/** Every file of the built shell in `folder` (`@protobase/ui`'s `dist/shell`), by its path inside it. */
export const readShellFiles = async (folder: string): Promise<ReleaseFile[]> => {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true })
  return Promise.all(
    entries
      .filter((entry) => entry.isFile())
      .map(async (entry) => {
        const full = path.join(entry.parentPath, entry.name)
        return { href: path.relative(folder, full).split(path.sep).join('/'), content: new Uint8Array(await readFile(full)) }
      }),
  )
}

/**
 * The release.json of the shell `files`, signed with `key`: bound to `order`, to `shellReleaseAppId` and to the
 * fingerprint of the native packages its protobase.shell.json names, as a host app that ships the same shell pins it.
 */
export const shellRelease = (files: ReleaseFile[], key: KeyObject, order: number) => {
  const manifest = files.find((file) => file.href === shellManifest)
  if (!manifest) throw new Error(`The shell holds no ${shellManifest}: give the folder of a built shell`)
  const { native } = JSON.parse(new TextDecoder().decode(manifest.content)) as { native?: unknown }
  if (!isVersions(native)) throw new Error(`The shell's ${shellManifest} names no native packages, as a map of package names to versions`)
  const page = files.find((file) => file.href === 'index.html')
  const problem = page ? appPageProblem(page.content) : 'the shell has no index.html'
  if (problem) throw new Error(`The shell release cannot be written: ${problem}`)
  return composeRelease(files, { key, order, appId: shellReleaseAppId, fingerprint: nativeFingerprint(native) })
}

/** Checks the attached shell's signature, its unpacked files and their signed Protobase version before deploying. */
export const verifyShellRelease = (files: ReleaseFile[], key: KeyObject, version: string) => {
  const statement = files.find((file) => file.href === releaseStatementFile)
  if (!statement) throw new Error(`The shell holds no ${releaseStatementFile}`)
  const sidecar = files.find((file) => file.href === releaseSignatureFile)
  if (!sidecar) throw new Error(`The shell holds no ${releaseSignatureFile}`)
  const decoder = new TextDecoder('utf-8', { ignoreBOM: true })
  const signature = decoder.decode(sidecar.content)
  if (!isReleaseSignature(signature)) throw new Error(`Invalid encoding in ${releaseSignatureFile}`)
  const signed = Buffer.concat([Buffer.from(releaseStatementContext), statement.content])
  if (key.asymmetricKeyType !== 'rsa' || !verify('sha256', signed, key, Buffer.from(signature, releaseSignatureEncoding))) {
    throw new Error(`${releaseStatementFile} does not verify with the pinned shell public key`)
  }
  const { appId, manifest } = JSON.parse(decoder.decode(statement.content)) as ReleaseBinding
  const shellFiles = files.filter((file) => file !== statement && file !== sidecar)
  if (appId !== shellReleaseAppId || !isDeepStrictEqual(manifest, releaseManifest(shellFiles))) {
    throw new Error(`${releaseStatementFile} does not describe the unpacked Protobase shell`)
  }
  const shell = shellFiles.find((file) => file.href === shellManifest)
  if (!shell) throw new Error(`The shell holds no ${shellManifest}`)
  const { protobase } = JSON.parse(decoder.decode(shell.content)) as { protobase?: unknown }
  if (protobase !== version) throw new Error(`${shellManifest} does not name Protobase ${version}`)
  return signature
}

/** The Workers static assets rule for the verified signature of the archive being deployed. */
export const shellSiteHeaders = (signature: string) => {
  const header = `  ${releaseSignatureHeader}: ${signature}`
  if (header.length > 2000) throw new Error('The shell signature exceeds the static asset header line limit')
  return `/${releaseStatementFile}\n${header}\n`
}
