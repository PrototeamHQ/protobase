import { createHash, generateKeyPairSync, randomBytes, verify } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { releaseStatementContext } from '@protobase/schema/internal'
import { nativeFingerprint } from '@protobase/server/mobile-release'
import { oauthWellKnownPaths } from '@protobase/server'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { prebuildifyFiles, writePackage } from '../support/packages'
import { protobaseVersion } from '../../src/version/version'
import { buildDeployBundle } from '../../src/build/deploy-bundle'
import { pinnedNative } from '../../src/mobile/pinned-packages'
import { testPng } from '../support/png'
import { expectDebugIdMap } from '../support/source-maps'

const root = path.resolve(__dirname, '../../../..')

const writeFiles = async (dir: string, files: Record<string, string>) => {
  for (const [file, content] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(dir, file)), { recursive: true })
    await writeFile(path.join(dir, file), content)
  }
  return dir
}

// Inside tests/apps/erp, so the project's @protobase imports resolve.
const createProject = (files: Record<string, string>) => writeFiles(path.join(root, 'tests/apps/erp', `.deploy-test-${randomBytes(4).toString('hex')}`), files)

const things = `import { f, resource } from '@protobase/schema'
export const things = resource('things').table('things').fields({ id: f.integer() }).primaryKey((r) => r.id)
`

// The UI build takes seconds, more on a busy machine.
const buildTimeout = 120_000

// Each part a build carries beside the app is checked in detail by its own tests (theme.test.ts, app-icons.test.ts,
// copy-packages.test.ts, bundle-migrations.test.ts, bundle-mobile.test.ts, build-plugin.integration.test.ts, and the
// shell's in shell-chunks.integration.test.ts); these two builds show that each is wired into the bundle when the
// project has it, and left out when it has not.

// A project with one resource and a page whose layout carries a Tailwind class, and none of the other parts.
describe('buildDeployBundle of a project with one resource and a page', () => {
  let projectDir = ''
  let outDir = ''
  let before = 0
  let manifest: Awaited<ReturnType<typeof buildDeployBundle>>
  beforeAll(async () => {
    const page = `/** @jsxImportSource @protobase/layout */\nimport { Box, Page, Text, page } from '@protobase/layout'\nexport const home = page('home', <Page title="Home"><Box className="tracking-[0.42em]"><Text>Hi</Text></Box></Page>)\n`
    projectDir = await createProject({ 'config/index.ts': `${things}export { home } from './home/page'\n`, 'config/home/page.tsx': page })
    outDir = path.join(projectDir, 'dist')
    before = Date.now()
    manifest = await buildDeployBundle({ projectDir, outDir })
  }, buildTimeout)
  afterAll(() => rm(projectDir, { recursive: true, force: true }))

  it('writes a manifest of the API paths, versions, shell, plugins and change model, naming none of the parts the project lacks', async () => {
    // When the shell and then the bundle were built, which order the bundle's mobile releases.
    const shell = { protobase: protobaseVersion, pluginApi: 1, paths: ['/index.html', '/assets', '/protobase.sw.js'], builtAt: manifest.shell.builtAt }
    expect(manifest.shell.builtAt).toBeGreaterThanOrEqual(before)
    expect(manifest.builtAt).toBeGreaterThanOrEqual(manifest.shell.builtAt!)
    expect(manifest.builtAt).toBeLessThanOrEqual(Date.now())
    const plugins = [{ name: 'app', path: 'plugins/app/plugin.json', api: 1 }]
    const expected = { version: 3, protobase: protobaseVersion, builtAt: manifest.builtAt, server: 'protobase.config.js', public: 'public', spa: 'index.html', api: ['/api', ...oauthWellKnownPaths], plugins, theme: 'protobase.theme.css', shell, icons: { favicon: false, png: [] }, native: pinnedNative, changes: { resources: { things: { table: { schema: null, name: 'things' }, key: ['id'], tenant: null, personal: [] } } }, access: createHash('sha256').update(await readFile(path.join(outDir, 'protobase.config.js'))).digest('hex') }
    expect(manifest).toEqual(expected)
    expect(JSON.parse(await readFile(path.join(outDir, 'protobase.bundle.json'), 'utf8'))).toEqual(expected)
    expect(existsSync(path.join(outDir, 'node_modules'))).toBe(false)
    expect(existsSync(path.join(outDir, 'migrations'))).toBe(false)
  })

  it("writes the config module, the shell without source maps, an empty theme and Protobase's favicon", async () => {
    expect(await readFile(path.join(outDir, 'protobase.config.js'), 'utf8')).not.toContain('// @bun')
    expect(await readFile(path.join(outDir, 'public/index.html'), 'utf8')).toContain('src="/assets/index-')
    expect(existsSync(path.join(outDir, 'public/protobase.sw.js'))).toBe(true)
    expect((await readdir(path.join(outDir, 'public/assets'))).filter((file) => file.endsWith('.map'))).toEqual([])
    expect(await readFile(path.join(outDir, 'public/protobase.theme.css'), 'utf8')).toBe('')
    expect(await readFile(path.join(outDir, 'public/protobase.favicon.svg'), 'utf8')).toBe(await readFile(path.join(root, 'packages/ui/src/app/favicon.svg'), 'utf8'))
  })

  it('gives the project, which has no protobase.ui.tsx, a stylesheet of its own for the Tailwind classes its layouts carry', async () => {
    const plugin = JSON.parse(await readFile(path.join(outDir, 'public/plugins/app/plugin.json'), 'utf8')) as { css: string }
    expect(await readFile(path.join(outDir, 'public/plugins/app', plugin.css), 'utf8')).toContain('.tracking-\\[0\\.42em\\]{')
  })
})

// A bundled project outside the repository with nothing of Protobase installed, so the build uses the CLI's packages,
// carrying every part a build adds beside the app, built with source maps.
describe('buildDeployBundle of a bundled project with every part', () => {
  let projectDir = ''
  let outDir = ''
  const warnings: string[] = []
  const touchIcon = testPng(180)
  const signing = generateKeyPairSync('rsa', { modulusLength: 2048 })
  let manifest: Awaited<ReturnType<typeof buildDeployBundle>>
  beforeAll(async () => {
    projectDir = await realpath(await mkdtemp(path.join(tmpdir(), 'protobase-bundled-')))
    await writeFiles(projectDir, {
      'package.json': JSON.stringify({ name: 'app', type: 'module', devDependencies: { '@protobase/server': `^${protobaseVersion}` } }),
      'protobase.config.ts': `import { defineConfig } from '@protobase/config'
import { releaseStatementContext } from '@protobase/schema/internal'
import { nativeFingerprint } from '@protobase/server/mobile-release'
import { oauthWellKnownPaths } from '@protobase/server'
export default defineConfig({ name: oauthWellKnownPaths.length > 0 ? 'Shop' : 'None', writeHooks: ['hash'], jobs: { prune: {} }, mobile: { appId: 'com.example.shop', plugins: { '@capacitor/camera': '^8.0.1' } } })
`,
      'config/index.ts': `import { component } from '@protobase/layout'\n${things}export const RepairBoard = component<{ by: string }>('RepairBoard')\nexport const PlanCard = component('PlanCard')\n`,
      'ui/repair-board.tsx': `export const RepairBoard = ({ by }: { by: string }) => <p>Board by {by} 7c1d</p>\n`,
      'protobase.ui.tsx': `import { defineUi } from '@protobase/ui'\nimport { useState } from 'react'\nexport { RepairBoard } from './ui/repair-board'\nconst PlanCard = () => <p>{useState('Plan 4e2a')[0]}</p>\nexport default defineUi({ components: { PlanCard } })\n`,
      'hooks/hash.ts': `import { hash } from 'native-hash'\nexport default async () => void hash\n`,
      'jobs/prune.ts': `throw new Error('jobs/prune.ts ran at build time')\nexport default async () => {}\n`,
      'db/migrations/001_things.sql': 'create table things (id integer primary key);\n',
      'protobase.theme.css': ':root {\n  --primary: #0d9488;\n  --primry: red;\n}\n',
      'protobase.favicon.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="8"/></svg>',
    })
    await writeFile(path.join(projectDir, 'protobase.apple-touch-icon.png'), touchIcon)
    await writePackage(projectDir, { name: 'native-hash', dependencies: { 'node-gyp-build': '^4' } }, prebuildifyFiles)
    await writePackage(projectDir, { name: 'node-gyp-build' })
    outDir = path.join(projectDir, 'dist')
    // A job's file that throws on import still builds: the build never runs the code the app runs at serve time.
    manifest = await buildDeployBundle({ projectDir, outDir, sourceMaps: true, onWarning: (message) => warnings.push(message), signingKey: signing.privateKey })
  }, buildTimeout)
  afterAll(() => rm(projectDir, { recursive: true, force: true }))

  it("writes the mobile app's release.json beside the public files, listing each of them, signed with the app's key", async () => {
    const { payload, signature } = JSON.parse(await readFile(path.join(outDir, 'public/release.json'), 'utf8')) as { payload: string; signature: string }
    const bytes = Buffer.from(payload, 'hex')
    expect(verify('sha256', Buffer.concat([Buffer.from(releaseStatementContext), bytes]), signing.publicKey, Buffer.from(signature, 'hex'))).toBe(true)
    const { manifest: files, order, appId, fingerprint } = JSON.parse(bytes.toString()) as { manifest: { href: string }[]; order: number; appId: string; fingerprint: string }
    const publicFiles = (await readdir(path.join(outDir, 'public'), { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile()).map((entry) => path.relative(path.join(outDir, 'public'), path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    expect(files.map((file) => file.href).sort()).toEqual(publicFiles.filter((file) => file !== 'release.json').sort())
    expect({ order, appId, fingerprint }).toEqual({ order: manifest.builtAt, appId: 'com.example.shop', fingerprint: nativeFingerprint(pinnedNative, { '@capacitor/camera': '^8.0.1' }) })
  })

  it("names the CLI's version and each part in the manifest, and leaves @protobase packages to the serve runtime", async () => {
    const parts = { protobase: protobaseVersion, plugins: [{ name: 'app', path: 'plugins/app/plugin.json', api: 1 }], theme: 'protobase.theme.css', icons: { favicon: true, png: ['appleTouch'] }, nodeModules: 'node_modules', migrations: 'migrations', mobile: { appId: 'com.example.shop', plugins: { '@capacitor/camera': '^8.0.1' }, push: false } }
    expect(manifest).toMatchObject(parts)
    expect(JSON.parse(await readFile(path.join(outDir, 'protobase.bundle.json'), 'utf8'))).toMatchObject(parts)
    const code = await readFile(path.join(outDir, 'protobase.config.js'), 'utf8')
    expect(code).toContain('from "@protobase/config"')
    expect(code).toContain('from "@protobase/server"')
  })

  it("carries the project's theme with its warnings, its icons, its native package and its migrations", async () => {
    expect(await readFile(path.join(outDir, 'public/protobase.theme.css'), 'utf8')).toBe(':root{--primary:#0d9488;--primry:red}')
    expect(warnings).toEqual(['protobase.theme.css:1: --primry is not a token the app reads; check its name'])
    expect(await readFile(path.join(outDir, 'public/protobase.favicon.svg'), 'utf8')).toBe(await readFile(path.join(projectDir, 'protobase.favicon.svg'), 'utf8'))
    expect(await readFile(path.join(outDir, 'public/protobase.apple-touch-icon.png'))).toEqual(touchIcon)
    expect((await readdir(path.join(outDir, 'node_modules'))).sort()).toEqual(['native-hash', 'node-gyp-build'])
    expect(await readdir(path.join(outDir, 'migrations'))).toEqual(['001_things.sql'])
  })

  it('builds protobase.ui.tsx as the plugin app on the CLI\'s packages, its components exported by name', async () => {
    const plugin = JSON.parse(await readFile(path.join(outDir, 'public/plugins/app/plugin.json'), 'utf8')) as { entry: string }
    const code = await readFile(path.join(outDir, 'public/plugins/app', plugin.entry), 'utf8')
    expect(code).toContain('Board by')
    expect(code).toContain('Plan 4e2a')
    expect(code).toMatch(/export\s*\{[^}]*RepairBoard/)
  })

  it("writes each script of the shell and the plugins with a map beside it carrying the script's debug id", async () => {
    const assets = path.join(outDir, 'public/assets')
    // Chunks of generated code alone, such as the shared modules' re-exports, have no sources to map.
    const maps = (await readdir(assets)).filter((file) => file.endsWith('.js.map'))
    expect(maps).toContainEqual(expect.stringMatching(/^app-[\w-]+\.js\.map$/))
    expect(maps).toContainEqual(expect.stringMatching(/^parse-worker-[\w-]+\.js\.map$/))
    for (const map of maps) await expectDebugIdMap(path.join(assets, map.slice(0, -'.map'.length)))
    const plugin = JSON.parse(await readFile(path.join(outDir, 'public/plugins/app/plugin.json'), 'utf8')) as { entry: string }
    await expectDebugIdMap(path.join(outDir, 'public/plugins/app', plugin.entry))
  })

  // Last, as it changes the project: a build without the parts, of a theme that is more than tokens. The theme is checked
  // after the plugins are built, so the stripped project, with neither protobase.ui.tsx nor classes, shows it gets none.
  it('replaces the node_modules and migrations it wrote, builds no plugin without protobase.ui.tsx or classes, and refuses a theme that sets more than tokens', async () => {
    await writeFile(path.join(projectDir, 'protobase.config.ts'), 'export default {}\n')
    await writeFile(path.join(projectDir, 'config/index.ts'), things)
    await writeFile(path.join(projectDir, 'protobase.theme.css'), '.sidebar { background: red; }\n')
    for (const file of ['protobase.ui.tsx', 'ui', 'hooks', 'jobs', 'db']) await rm(path.join(projectDir, file), { recursive: true })
    await expect(buildDeployBundle({ projectDir, outDir })).rejects.toThrow('protobase.theme.css is not a theme:')
    expect(existsSync(path.join(outDir, 'node_modules'))).toBe(false)
    expect(existsSync(path.join(outDir, 'migrations'))).toBe(false)
    expect(existsSync(path.join(outDir, 'public/plugins'))).toBe(false)
  }, buildTimeout)
})

// What the build refuses before it builds the app.
describe('buildDeployBundle refuses', () => {
  let projectDir = ''
  afterEach(() => rm(projectDir, { recursive: true, force: true }))

  it('to delete a node_modules folder it did not write', async () => {
    projectDir = await createProject({ 'config/index.ts': things })
    await writePackage(projectDir, { name: 'own-dependency' })
    await expect(buildDeployBundle({ projectDir, outDir: projectDir })).rejects.toThrow(
      `${path.join(projectDir, 'node_modules')} was not written by \`protobase build\`; build into another folder (--out)`,
    )
    expect(existsSync(path.join(projectDir, 'node_modules/own-dependency/package.json'))).toBe(true)
  })

  it('to delete a migrations folder it did not write', async () => {
    projectDir = await createProject({ 'config/index.ts': things, 'migrations/001_own.sql': 'select 1;\n' })
    await expect(buildDeployBundle({ projectDir, outDir: projectDir })).rejects.toThrow(
      `${path.join(projectDir, 'migrations')} was not written by \`protobase build\`; build into another folder (--out)`,
    )
    expect(existsSync(path.join(projectDir, 'migrations/001_own.sql'))).toBe(true)
  })

  // property-finder's listings offered a district filter on a field that was not filterable, which the API refused.
  it('a view that filters by a field its resource does not mark filterable', async () => {
    projectDir = await createProject({
      'config/index.ts': `export { things } from './things/data'\n`,
      'config/things/data.ts': `import { f, resource } from '@protobase/schema'\nexport const things = resource('things').table('things').fields({ id: f.integer(), district: f.text() }).primaryKey((r) => r.id)\n`,
      'config/things/ui.ts': `import { view } from '@protobase/schema'\nimport type { things } from './data'\nexport const thingsView = view<typeof things>('things').filters((r, w) => [w.facets(r.district)])\n`,
    })
    const outDir = path.join(projectDir, 'dist')
    await expect(buildDeployBundle({ projectDir, outDir })).rejects.toThrow(
      'View "things": the facets filter uses "district", which is not filterable, so the API refuses it: mark "district" .filterable()',
    )
    expect(existsSync(path.join(outDir, 'public'))).toBe(false)
  }, buildTimeout)

  it('a component the config declares and protobase.ui.tsx does not export', async () => {
    projectDir = await createProject({
      'config/index.ts': `import { component } from '@protobase/layout'\n${things}export const PlanCard = component('PlanCard')\n`,
      'protobase.ui.tsx': `export const Hello = () => <p>Hello</p>\n`,
    })
    const outDir = path.join(projectDir, 'dist')
    await expect(buildDeployBundle({ projectDir, outDir })).rejects.toThrow(
      "The config declares component('PlanCard'), but protobase.ui.tsx exports no component by that name. Export each from its own file and re-export it, such as: export { PlanCard } from './ui/PlanCard'",
    )
    expect(existsSync(path.join(outDir, 'public'))).toBe(false)
  }, buildTimeout)
})
