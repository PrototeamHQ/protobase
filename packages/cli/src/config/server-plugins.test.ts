import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { defineServerPlugin } from '@protobase/server'
import { mergeConfig } from './merge-config'
import type { ProjectFiles } from './project-files'
import { projectServerPlugins } from './server-plugins'

const reviewTools = defineServerPlugin({ name: 'review-tools', contribute: () => ({}) })

const packages: Record<string, unknown> = { '@acme/review-tools': { default: reviewTools }, '@acme/not-a-plugin': { default: { name: 'x' } } }

const files: ProjectFiles = {
  resources: async () => ({}),
  functions: {},
  module: () => undefined,
  folder: () => [],
  package: async (name) => {
    if (!Object.hasOwn(packages, name)) throw new Error(`no package ${name}`)
    return packages[name] as Record<string, unknown>
  },
}

const configWith = (serverPlugins?: Array<{ package: string; settings?: Record<string, string> }>) => mergeConfig({ config: { name: 'app', ...(serverPlugins && { serverPlugins }) }, files, label: 'app' })

describe('projectServerPlugins', () => {
  it("loads the config's plugins from the project's packages, then those of PROTOBASE_SERVER_PLUGINS, by module path too", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'server-plugin-'))
    const file = path.join(dir, 'guest-access.mjs')
    await writeFile(file, "export default { kind: 'protobase-server-plugin', name: 'guest-access', contribute: () => ({}) }\n")
    const plugins = await projectServerPlugins(configWith([{ package: '@acme/review-tools', settings: { tone: 'green' } }]), { PROTOBASE_SERVER_PLUGINS: file })
    expect(plugins.map(({ plugin, settings, source }) => ({ name: plugin.name, settings, source }))).toEqual([
      { name: 'review-tools', settings: { tone: 'green' }, source: '@acme/review-tools' },
      { name: 'guest-access', settings: undefined, source: file },
    ])
  })

  it('stops startup on a package whose default export is no server plugin', async () => {
    await expect(projectServerPlugins(configWith(), { PROTOBASE_SERVER_PLUGINS: '@acme/not-a-plugin' })).rejects.toThrow('The server plugin @acme/not-a-plugin has no defineServerPlugin(...) as its default export')
  })
})
