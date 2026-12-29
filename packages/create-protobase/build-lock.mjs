// Before publication, resolve the release from the very archives that will be uploaded. Bun records their
// dependencies and integrity as usual. Only the location changes when they reach the registry.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { appPackage } from './src/app-package.ts'
import { version } from './package.json'

const dir = mkdtempSync(path.join(tmpdir(), 'protobase-lock-'))
try {
  const app = appPackage(version)
  const archives = JSON.parse(process.argv[2] ?? '{}')
  const overrides = Object.fromEntries(Object.entries(archives).map(([name, file]) => [name, `file:${file}`]))
  const install = () => execFileSync('bun', ['install', '--lockfile-only', '--ignore-scripts'], { cwd: dir, stdio: 'inherit' })
  const save = (value) => writeFileSync(path.join(dir, 'package.json'), JSON.stringify(value))
  const pinned = Object.fromEntries(Object.entries(app.devDependencies).map(([name, range]) => [name, name.startsWith('@protobase/') ? version : range]))
  save({ ...app, devDependencies: pinned, overrides })
  install()
  const file = path.join(dir, 'bun.lock')
  const lock = Bun.JSONC.parse(readFileSync(file, 'utf8'))
  delete lock.overrides
  for (const [name, archive] of Object.entries(archives)) {
    const entry = lock.packages[name]
    if (!entry) continue
    if (entry.length !== 3 || !entry[0].endsWith(path.basename(archive)) || !entry[2].startsWith('sha512-')) throw new Error(`Unexpected lock entry for ${name}`)
    lock.packages[name] = [`${name}@${version}`, '', entry[1], entry[2]]
  }
  save(app)
  writeFileSync(file, JSON.stringify(lock))
  install()
  const text = readFileSync(file, 'utf8')
  if (text.includes('.tgz') || Bun.JSONC.parse(text).packages['@protobase/cli'][0] !== `@protobase/cli@${version}`) throw new Error('Invalid app lockfile')
  writeFileSync('dist/app-lock.json', JSON.stringify(Bun.JSONC.parse(text)))
} finally {
  rmSync(dir, { recursive: true, force: true })
}
