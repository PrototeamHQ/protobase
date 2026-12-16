import { mkdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { readSigningKey, shellReleaseSite } from '@protobase/server/mobile-release'
import { readShell } from './shell-files'

/**
 * Writes the static site that serves the shell built in <shell folder> to host apps as a live update, into <out
 * folder>, which it empties first: signed with the key in PROTOBASE_MOBILE_SIGNING_KEY, for each app id in
 * PROTOBASE_SHELL_APP_IDS, separated by commas (docs/website/src/content/docs/guides/mobile-app.md#in-a-host-apps-own-views).
 * Usage: bun scripts/shell-release/main.ts <shell folder> <out folder>
 */
const [shellFolder, outFolder] = process.argv.slice(2)
if (!shellFolder || !outFolder) throw new Error('Usage: bun scripts/shell-release/main.ts <shell folder> <out folder>')
const key = readSigningKey(process.env)
if (!key) throw new Error('PROTOBASE_MOBILE_SIGNING_KEY holds no key to sign the shell release with')
const appIds = (process.env.PROTOBASE_SHELL_APP_IDS ?? '').split(',').map((id) => id.trim()).filter(Boolean)
const site = shellReleaseSite({ ...(await readShell(shellFolder)), key, appIds })
await rm(outFolder, { recursive: true, force: true })
for (const [file, content] of site) {
  const target = path.join(outFolder, file)
  await mkdir(path.dirname(target), { recursive: true })
  await writeFile(target, content)
}
console.log(`Wrote the shell release for ${appIds.join(', ')} into ${outFolder}: ${site.size} files`)
