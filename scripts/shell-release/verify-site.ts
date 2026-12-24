import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { releaseSignatureFile, releaseSignatureHeader, releaseStatementFile } from '@protobase/schema/internal'

const [shellFolder, origin] = process.argv.slice(2)
if (!shellFolder || !origin) throw new Error('Usage: bun scripts/shell-release/verify-site.ts <shell folder> <origin>')

const signature = await readFile(path.join(shellFolder, releaseSignatureFile), 'utf8')
for (const file of [releaseStatementFile, 'index.html']) {
  const response = await fetch(new URL(`/${file}`, origin), { redirect: 'manual', signal: AbortSignal.timeout(60_000) })
  if (response.status !== 200) throw new Error(`The shell site returned HTTP ${response.status} for /${file} (expected 200).`)
  const local = await readFile(path.join(shellFolder, file))
  if (!local.equals(Buffer.from(await response.arrayBuffer()))) throw new Error(`The shell site's /${file} differs from the release archive.`)
  if (file === releaseStatementFile && response.headers.get(releaseSignatureHeader) !== signature) {
    throw new Error(`The shell site's ${releaseSignatureHeader} differs from the release archive.`)
  }
}
