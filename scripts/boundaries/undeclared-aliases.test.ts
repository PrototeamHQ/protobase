import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { undeclaredAliases } from './undeclared-aliases'

let dir: string
afterEach(() => rmSync(dir, { recursive: true, force: true }))

it('names the aliases of packages that are no dependency', () => {
  dir = mkdtempSync(path.join(tmpdir(), 'aliases-'))
  const write = (folder: string, manifest: object) => {
    mkdirSync(path.join(dir, folder))
    writeFileSync(path.join(dir, folder, 'package.json'), JSON.stringify(manifest))
  }
  mkdirSync(path.join(dir, 'left-over'))
  write('plain', { name: 'plain' })
  write('app', {
    name: 'app',
    imports: { '#own': './own.js', '#listed': '@scope/listed/entry', '#dev': 'dev-only', '#missing': '@scope/missing/entry' },
    dependencies: { '@scope/listed': '1.0.0' },
    devDependencies: { 'dev-only': '1.0.0' },
  })
  expect(undeclaredAliases(dir)).toEqual([
    'app: #dev names dev-only, which its dependencies do not list',
    'app: #missing names @scope/missing/entry, which its dependencies do not list',
  ])
})
