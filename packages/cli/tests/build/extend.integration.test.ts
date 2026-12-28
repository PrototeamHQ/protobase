import { randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { configExports } from '@protobase/server/config-exports'
import { buildDeployBundle } from '../../src/build/deploy-bundle'
import { projectOptions, projectResources } from '../../src/config/project-parts'
import { loadBundle } from '../../src/serve/load-bundle'
import { resolveExtensions } from '../../src/project/extensions'

const root = path.resolve(__dirname, '../../../..')

const write = async (dir: string, files: Record<string, string>) => {
  for (const [file, content] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(dir, file)), { recursive: true })
    await writeFile(path.join(dir, file), content)
  }
  return dir
}

// Inside tests/apps/erp, so the project's @protobase imports resolve.
const createProject = (files: Record<string, string>) => write(path.join(root, 'tests/apps/erp', `.extend-test-${randomBytes(4).toString('hex')}`), files)

// Outside the repository, with no node_modules: its @protobase and React imports can only resolve from the project.
const createExtension = async (files: Record<string, string>) => write(await mkdtemp(path.join(tmpdir(), 'protobase-extension-')), files)

const things = `import { f, resource } from '@protobase/schema'
export const things = resource('things').table('things').fields({ id: f.integer() }).primaryKey((r) => r.id)
`

const tool = (name: string) => `defineTool({ name: '${name}', description: 'Shows the card.', parameters: { type: 'object' }, run: async (_args, { show }) => {
  show(widget('ProtobaseTestCard', {}))
  return 'shown'
} })`

const toolsFile = (name: string) => `import { defineTool, widget } from '@protobase/server'
export default [${tool(name)}]
`

const extensionFiles = {
  'protobase.config.ts': 'export default {}\n',
  'assistant/tools.ts': toolsFile('protobase_test_show'),
}

// The UI build takes seconds, more on a busy machine.
const buildTimeout = 120_000

describe('protobase build --extend', () => {
  let projectDir = ''
  let extensionDir = ''
  afterEach(async () => {
    await rm(projectDir, { recursive: true, force: true })
    await rm(extensionDir, { recursive: true, force: true })
  })

  it("merges the extension's tool into the served config", async () => {
    projectDir = await createProject({ 'config/index.ts': things })
    extensionDir = await createExtension(extensionFiles)
    const outDir = path.join(projectDir, 'dist')
    await buildDeployBundle({ projectDir, outDir, extensions: resolveExtensions([extensionDir]) })

    const served = await loadBundle(path.join(outDir, 'protobase.config.js'))
    expect(Object.keys(await projectResources(served))).toEqual(['things'])
    const { assistant } = await projectOptions(served)
    expect(assistant && assistant.tools?.map((entry) => entry.name)).toEqual(['protobase_test_show'])
  }, buildTimeout)

  it('describes the built-in and extended resources the bundle serves', async () => {
    projectDir = await createProject({
      'protobase.config.ts': 'export default { auth: false, webhooks: { deliveryLog: true } }',
      'config/index.ts': things,
    })
    extensionDir = await createExtension({
      'protobase.config.ts': 'export default {}',
      'config/index.ts': `import { f, resource } from '@protobase/schema'
export const notes = resource('notes').table('notes').fields({ id: f.integer() }).primaryKey((r) => r.id).live()
`,
    })
    const outDir = path.join(projectDir, 'dist')
    const manifest = await buildDeployBundle({ projectDir, outDir, extensions: resolveExtensions([extensionDir]) })
    const served = await loadBundle(path.join(outDir, 'protobase.config.js'))
    const resources = configExports(await projectResources(served)).resources.map((resource) => resource.toModel().name)
    expect(resources.sort()).toEqual(['notes', 'things', 'webhook_deliveries', 'webhook_delivery_log', 'webhook_subscriptions'])
    expect(Object.keys(manifest.changes?.resources ?? {}).sort()).toEqual(resources)
    expect(manifest.realtime?.open_channels).toBeDefined()
  }, buildTimeout)

  it("fails to build a served app whose assistant tool the extension defines too, naming both", async () => {
    projectDir = await createProject({
      'config/index.ts': things,
      'assistant/tools.ts': toolsFile('protobase_test_show'),
    })
    extensionDir = await createExtension({ 'protobase.config.ts': extensionFiles['protobase.config.ts'], 'assistant/tools.ts': extensionFiles['assistant/tools.ts'] })
    const outDir = path.join(projectDir, 'dist')
    await buildDeployBundle({ projectDir, outDir, extensions: resolveExtensions([extensionDir]) })
    await expect(projectOptions(await loadBundle(path.join(outDir, 'protobase.config.js')))).rejects.toThrow(
      `The assistant tool "protobase_test_show" is defined twice, by ${path.basename(extensionDir)} and by config/index.ts; rename one of them`,
    )
  }, buildTimeout)

  it('refuses a folder without a config', async () => {
    extensionDir = await createExtension({ 'README.md': 'nothing here' })
    expect(() => resolveExtensions([extensionDir])).toThrow(`--extend ${extensionDir}: ${await realpath(extensionDir)} has no protobase.config.ts`)
    expect(() => resolveExtensions([path.join(extensionDir, 'missing')])).toThrow(`there is no folder ${path.join(extensionDir, 'missing')}`)
  })
})
