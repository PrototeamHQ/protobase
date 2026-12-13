import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'

/**
 * The SHA-256 in hex of a built config module, which holds every access rule of the app: what a release's `migrate`
 * compares with the one the database holds to end the live tokens given under the config before (`rotateLiveAccess`).
 */
export const configCodeHash = async (file: string) => createHash('sha256').update(await readFile(file)).digest('hex')
