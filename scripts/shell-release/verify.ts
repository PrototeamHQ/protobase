import { readShellFiles, readShellReleasePublicKey, verifyShellRelease } from './shell-release'

const [shellFolder, version] = process.argv.slice(2)
if (!shellFolder || !version) {
  throw new Error('Usage: bun scripts/shell-release/verify.ts <shell folder> <version>')
}
verifyShellRelease(await readShellFiles(shellFolder), await readShellReleasePublicKey(), version)
