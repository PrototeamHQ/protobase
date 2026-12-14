import { randomBytes } from 'node:crypto'
import { linkSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

/**
 * The server's superuser password kept in `file`: made on first use, 24 random bytes in base64url, readable by its owner
 * alone, and read back after. The password is written to a file of its own and linked into place, which fails when
 * `file` exists: of two first uses at once, one publishes a whole password and the other reads it.
 */
export const keptPassword = (file: string): string => {
  const kept = readPassword(file)
  if (kept !== undefined) return kept
  const password = randomBytes(24).toString('base64url')
  mkdirSync(path.dirname(file), { recursive: true })
  const draft = `${file}.${randomBytes(6).toString('hex')}`
  writeFileSync(draft, `${password}\n`, { mode: 0o600 })
  try {
    linkSync(draft, file)
    return password
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    return keptPassword(file)
  } finally {
    rmSync(draft, { force: true })
  }
}

const readPassword = (file: string) => {
  try {
    return readFileSync(file, 'utf8').trim()
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}
