import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { writeProjectTypes } from '../../src/project/project-types'

// The TypeScript apps type-check with, the scratch preset's, which may differ from the one this repository uses.
const tsc = path.resolve(__dirname, '../../../../tests/apps/scratch/node_modules/typescript/bin/tsc')

// A project with nothing installed whose tsconfig.json extends the generated one, type-checked by TypeScript.
describe('.protobase/tsconfig.json', () => {
  let projectDir = ''
  beforeEach(async () => {
    projectDir = await realpath(await mkdtemp(path.join(tmpdir(), 'protobase-types-')))
  })
  afterEach(() => rm(projectDir, { recursive: true, force: true }))

  const write = async (files: Record<string, string>) => {
    for (const [file, content] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(projectDir, file)), { recursive: true })
      await writeFile(path.join(projectDir, file), content)
    }
  }

  const typecheck = () => spawnSync('node', [tsc, '-p', projectDir], { encoding: 'utf8' })

  const tsconfig = JSON.stringify({
    extends: './.protobase/tsconfig.json',
    compilerOptions: { target: 'ES2023', lib: ['ES2023', 'DOM'], module: 'ESNext', moduleResolution: 'Bundler', jsx: 'react-jsx', strict: true, skipLibCheck: true, noEmit: true, types: [] },
  })

  const data = [
    "import type { Kysely } from 'kysely'",
    "import { defineConfig } from '@protobase/config'",
    "import { f, resource } from '@protobase/schema'",
    "export const things = resource('things').table('things').fields({ id: f.integer() }).primaryKey((r) => r.id)",
    'export type Db = Kysely<{ things: { id: number } }>',
    "export default defineConfig({ name: 'Shop' })",
    '',
  ].join('\n')

  const config = (column: string) =>
    [
      "import { Page, Table, layout, page } from '@protobase/layout'",
      "export { things } from '../data'",
      `export const list = page('list', layout(() => Page({ title: 'Things', children: Table({ resource: 'things', columns: ['${column}'], sort: ['id desc'] }) })))`,
      '',
    ].join('\n')

  it("types a bundled project's @protobase and runtime-supplied imports from the CLI and its layouts by its resources, and real mistakes still fail", async () => {
    await write({ 'package.json': JSON.stringify({ name: 'app', devDependencies: { '@protobase/server': '*' } }), 'tsconfig.json': tsconfig, 'data.ts': data, 'config/index.ts': config('id') })
    await writeProjectTypes(projectDir)
    const generated = JSON.parse(await readFile(path.join(projectDir, '.protobase/tsconfig.json'), 'utf8'))
    expect(Object.keys(generated.compilerOptions.paths)).toEqual(expect.arrayContaining(['@protobase/server', '@protobase/layout/jsx-runtime', 'kysely', 'zod']))
    expect(generated.compilerOptions.paths).not.toHaveProperty('*')
    expect(generated.compilerOptions.paths).not.toHaveProperty('react')
    expect(generated.include).toEqual(['../**/*', 'register.d.ts'])
    expect(await readFile(path.join(projectDir, '.protobase/register.d.ts'), 'utf8')).toContain("import type * as app from '../config/index'")
    expect(await readFile(path.join(projectDir, '.protobase/.gitignore'), 'utf8')).toBe('*\n')
    expect(typecheck()).toMatchObject({ status: 0, stdout: '' })

    // The mistakes in one check: each run type-checks the whole CLI's types afresh, the slowest part of this test.
    await writeFile(path.join(projectDir, 'data.ts'), `${data}export const wrong: string = defineConfig({ name: 'Shop' })\nimport 'left-pad'\n`)
    await writeFile(path.join(projectDir, 'config/index.ts'), config('nope'))
    const mistakes = typecheck().stdout
    expect(mistakes).toContain("data.ts(7,14): error TS2322: Type 'DefinedConfig<{}, DefaultAuthRoles>' is not assignable to type 'string'.")
    expect(mistakes).toContain("Cannot find module or type declarations for side-effect import of 'left-pad'")
    expect(mistakes).toMatch(/config\/index\.ts\(3,\d+\): error TS2322: Type '"nope"' is not assignable to type 'TableColumn<"things">'/)
  }, 120_000)

  it("holds no paths in a locked project, whose installed packages type themselves", async () => {
    await write({ 'package.json': JSON.stringify({ name: 'app', dependencies: { '@protobase/server': '*' } }) })
    await writeProjectTypes(projectDir)
    expect(JSON.parse(await readFile(path.join(projectDir, '.protobase/tsconfig.json'), 'utf8'))).toEqual({ compilerOptions: {} })
  })

  // Vite reloads every module on a write to a tsconfig.json, so a second command must not touch a running dev server's.
  it('leaves an unchanged file unwritten', async () => {
    await write({ 'package.json': JSON.stringify({ name: 'app', dependencies: { '@protobase/server': '*' } }) })
    await writeProjectTypes(projectDir)
    const file = path.join(projectDir, '.protobase/tsconfig.json')
    const written = (await stat(file, { bigint: true })).mtimeNs
    await new Promise((resolve) => setTimeout(resolve, 20))
    await writeProjectTypes(projectDir)
    expect((await stat(file, { bigint: true })).mtimeNs).toBe(written)
  })
})
