import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { releaseStatementFile, type ReleaseManifestEntry } from '@protobase/schema/internal'

// A field of the JSON object `text` is, a part of the release in `file`
const fieldOf = (text: string, name: string, file: string) => {
  try {
    return (JSON.parse(text) as Record<string, unknown> | null)?.[name]
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error(`${file} is no release: its ${name} is in no JSON`, { cause: error })
    throw error
  }
}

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
  const payload = fieldOf(text, 'payload', file)
  if (typeof payload !== 'string') throw new Error(`${file} is no release: it has no payload`)
  const manifest = fieldOf(Buffer.from(payload, 'hex').toString(), 'manifest', file) as ReleaseManifestEntry[] | undefined
  if (!Array.isArray(manifest)) throw new Error(`${file} is no release: its payload names no manifest`)
  return [releaseStatementFile, ...manifest.map(({ href }) => href)].map((href) => `/${href}`)
}
