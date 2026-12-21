import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { releaseStatementFile, type ReleaseManifestEntry } from '@protobase/schema/internal'

/**
 * The URL paths of the mobile app's release the shell in `dir` carries, its `release.json` and every file that names;
 * none for a shell that carries none. The signature is the app's to check, as a server holds no key.
 */
export const shellReleasePaths = async (dir: string): Promise<string[] | undefined> => {
  const file = path.join(dir, releaseStatementFile)
  const text = await readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return undefined
    throw error
  })
  if (text === undefined) return
  const { payload } = JSON.parse(text) as { payload?: unknown }
  if (typeof payload !== 'string') throw new Error(`${file} is no release: it has no payload`)
  const { manifest } = JSON.parse(Buffer.from(payload, 'hex').toString()) as { manifest?: ReleaseManifestEntry[] }
  if (!Array.isArray(manifest)) throw new Error(`${file} is no release: its payload names no manifest`)
  return [releaseStatementFile, ...manifest.map(({ href }) => href)].map((href) => `/${href}`)
}
