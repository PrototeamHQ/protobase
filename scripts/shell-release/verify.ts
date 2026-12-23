import { createPublicKey } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { readShellFiles, verifyShellRelease } from './shell-release'

const [shellFolder, publicKeyFile, version] = process.argv.slice(2)
if (!shellFolder || !publicKeyFile || !version) {
  throw new Error('Usage: bun scripts/shell-release/verify.ts <shell folder> <public key file> <version>')
}
verifyShellRelease(await readShellFiles(shellFolder), createPublicKey(await readFile(publicKeyFile)), version)
