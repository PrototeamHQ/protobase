import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { readShellFiles, readShellReleasePublicKey, shellSiteHeaders, verifyShellRelease } from './shell-release'

const [shellFolder, version] = process.argv.slice(2)
if (!shellFolder || !version) {
  throw new Error('Usage: bun scripts/shell-release/verify.ts <shell folder> <version>')
}
const signature = verifyShellRelease(await readShellFiles(shellFolder), await readShellReleasePublicKey(), version)
await writeFile(path.join(shellFolder, '_headers'), shellSiteHeaders(signature), { flag: 'wx' })
