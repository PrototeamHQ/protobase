import { describe, expect, it } from 'vitest'
import type { ProtobaseConfig } from '@protobase/config'
import type { AuthHooks } from '@protobase/server'
import { f, resource } from '@protobase/schema'
import { mergeConfig } from './merge-config'
import type { ProjectFiles } from './project-files'
import { configModules } from './project-modules'

const tickets = resource('tickets').table('tickets').fields({ id: f.integer() }).primaryKey((r) => r.id)

const files: ProjectFiles = {
  resources: async () => ({ tickets }),
  functions: {},
  module: () => undefined,
  folder: () => [],
  package: () => Promise.reject(new Error('no packages')),
}

const modules = async (config: ProtobaseConfig) => Object.keys(await configModules(mergeConfig({ config: { name: 'app', assistant: false, ...config }, files, label: 'app' })))

describe('the schema modules of an app', () => {
  it('needs jobs for registered sender verifiers, even without a linked provider', async () => {
    const auth = { personalMail: [] }
    expect(await modules({ auth })).not.toContain('jobs')
    const hooks: AuthHooks = { senderVerifiers: (add) => add({ id: 'check', verify: async () => ({ state: 'failed', error_code: 'unknown' }) }) }
    const withHooks = { ...files, module: (file: string) => file === 'auth/hooks.ts' ? async () => ({ ...hooks }) : undefined }
    const config = mergeConfig({ config: { auth }, files: withHooks, label: 'app' })
    expect(Object.keys(await configModules(config))).toContain('jobs')
  })

  it('includes the logout queue for a provider with no other jobs, even when it also serves MCP', async () => {
    expect(await modules({ auth: { openIdProvider: true } })).toContain('jobs')
    expect(await modules({ auth: { openIdProvider: true, mcp: true } })).toContain('jobs')
    expect(await modules({ auth: { mcp: true } })).not.toContain('jobs')
  })
})
