import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { releaseSignatureFile, releaseStatementFile, type ReleaseManifestEntry } from '@protobase/schema/internal'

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
 * The URL paths of the trusted shell on disk, including the release metadata and the files it names.
 * The app verifies the signature against the public key pinned in its binary.
 */
export const shellReleasePaths = async (dir: string): Promise<string[] | undefined> => {
  const file = path.join(dir, releaseStatementFile)
  const text = await readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return undefined
    throw error
  })
  if (text === undefined) return
  const manifest = fieldOf(text, 'manifest', file) as ReleaseManifestEntry[] | undefined
  if (!Array.isArray(manifest)) throw new Error(`${file} is no release: it names no manifest`)
  return [releaseStatementFile, releaseSignatureFile, ...manifest.map(({ href }) => href)].map((href) => `/${href}`)
}
