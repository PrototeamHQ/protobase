import { createPublicKey } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { readSigningKey } from '@protobase/server/mobile-release'
import { releaseStatementFile } from '@protobase/schema/internal'
import { readShellFiles, shellRelease } from './shell-release'

/**
 * Writes the shell release of the built shell in <shell folder> into it, as release.json, signed with the key in
 * PROTOBASE_MOBILE_SIGNING_KEY and ordered by <order>, in ms; and that key's public key, PEM, to <public key file>.
 * Usage: bun scripts/shell-release/main.ts <shell folder> <order> <public key file>
 */
const [shellFolder, orderText, publicKeyFile] = process.argv.slice(2)
if (!shellFolder || !orderText || !publicKeyFile) throw new Error('Usage: bun scripts/shell-release/main.ts <shell folder> <order> <public key file>')
const order = Number(orderText)
if (!Number.isSafeInteger(order) || order <= 0) throw new Error(`${orderText} is no order: give the release's time in ms`)
const key = readSigningKey(process.env)
if (!key) throw new Error('PROTOBASE_MOBILE_SIGNING_KEY holds no key to sign the shell release with')
await writeFile(path.join(shellFolder, releaseStatementFile), shellRelease(await readShellFiles(shellFolder), key, order))
await writeFile(publicKeyFile, createPublicKey(key).export({ type: 'spki', format: 'pem' }))
