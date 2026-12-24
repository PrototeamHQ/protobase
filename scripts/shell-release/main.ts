import { createPublicKey } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { readSigningKey } from '@protobase/server/mobile-release'
import { releaseSignatureFile, releaseStatementFile } from '@protobase/schema/internal'
import { readShellFiles, readShellReleasePublicKey, shellRelease } from './shell-release'

/**
 * Writes release.json and release.json.sig into <shell folder>, signed with the key in
 * PROTOBASE_MOBILE_SIGNING_KEY and ordered by <order>, in ms; and that key's public key, PEM, to <public key file>.
 * Usage: bun scripts/shell-release/main.ts <shell folder> <order> <public key file>
 */
const [shellFolder, orderText, publicKeyFile] = process.argv.slice(2)
if (!shellFolder || !orderText || !publicKeyFile) throw new Error('Usage: bun scripts/shell-release/main.ts <shell folder> <order> <public key file>')
const order = Number(orderText)
if (!Number.isSafeInteger(order) || order <= 0) throw new Error(`${orderText} is no order: give the release's time in ms`)
const key = readSigningKey(process.env)
if (!key) throw new Error('PROTOBASE_MOBILE_SIGNING_KEY holds no key to sign the shell release with')
const publicKey = createPublicKey(key)
if (!publicKey.equals(await readShellReleasePublicKey())) throw new Error('The signing key does not match the pinned shell public key')
const { bytes, signature } = shellRelease(await readShellFiles(shellFolder), key, order)
await writeFile(path.join(shellFolder, releaseStatementFile), bytes)
await writeFile(path.join(shellFolder, releaseSignatureFile), signature)
await writeFile(publicKeyFile, publicKey.export({ type: 'spki', format: 'pem' }))
