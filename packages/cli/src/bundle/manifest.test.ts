import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { bundleLayout, isApiPath, manifestFile, parseManifest, readManifest } from './manifest'

describe('isApiPath', () => {
  it('matches a prefix and the paths below it, not a longer segment', () => {
    const api = ['/api']
    expect(isApiPath(api, '/api')).toBe(true)
    expect(isApiPath(api, '/api/meta')).toBe(true)
    expect(isApiPath(api, '/api/v1:batchWrite')).toBe(true)
    expect(isApiPath(api, '/apiary')).toBe(false)
    expect(isApiPath(api, '/orders/api')).toBe(false)
  })

  it("sends a bundle's OAuth discovery documents to the API, the resource's own below its prefix too", () => {
    expect(isApiPath(bundleLayout.api, '/.well-known/oauth-authorization-server')).toBe(true)
    expect(isApiPath(bundleLayout.api, '/.well-known/oauth-protected-resource/api/mcp')).toBe(true)
    expect(isApiPath(bundleLayout.api, '/.well-known/openid-configuration')).toBe(true)
  })
})

describe('parseManifest', () => {
  const plugin = { name: 'app', path: 'plugins/app/plugin.json', api: 1 }
  const shell = { protobase: '0.12.0', pluginApi: 1, paths: ['/index.html', '/assets'] }
  const manifest = { version: 3, server: 'protobase.config.js', public: 'public', spa: 'index.html', api: ['/api'], plugins: [plugin], theme: 'protobase.theme.css', shell }

  it('accepts a version 3 manifest, with or without node_modules and migrations', () => {
    expect(parseManifest(manifest, 'm.json')).toEqual(manifest)
    expect(parseManifest({ ...manifest, plugins: [] }, 'm.json')).toEqual({ ...manifest, plugins: [] })
    expect(parseManifest({ ...manifest, plugins: [{ ...plugin, protobase: '>=0.12.0' }] }, 'm.json')).toEqual({ ...manifest, plugins: [{ ...plugin, protobase: '>=0.12.0' }] })
    expect(parseManifest({ ...manifest, nodeModules: 'node_modules' }, 'm.json')).toEqual({ ...manifest, nodeModules: 'node_modules' })
    expect(parseManifest({ ...manifest, migrations: 'migrations' }, 'm.json')).toEqual({ ...manifest, migrations: 'migrations' })
    expect(parseManifest({ ...manifest, native: { '@capacitor/core': '8.5.3' } }, 'm.json')).toEqual({ ...manifest, native: { '@capacitor/core': '8.5.3' } })
    expect(parseManifest({ ...manifest, mobile: { appId: 'com.example.shop', plugins: {} } }, 'm.json')).toEqual({ ...manifest, mobile: { appId: 'com.example.shop', plugins: {} } })
    expect(parseManifest({ ...manifest, mobile: { appId: 'com.example.shop', plugins: {}, push: true } }, 'm.json')).toEqual({ ...manifest, mobile: { appId: 'com.example.shop', plugins: {}, push: true } })
    // A bundle built before the manifest named the app id.
    expect(parseManifest({ ...manifest, mobile: { plugins: {} } }, 'm.json')).toEqual({ ...manifest, mobile: { plugins: {} } })
  })

  it("keeps the app's part of its Realtime entry", () => {
    const typing = { schema: { type: 'object' }, max_bytes: 256, per_second: 2, burst: 4 }
    const realtime = { client_events: { channels: { conversations: { events: { typing } } } }, open_channels: { prefixes: ['sb:'], bytes_per_second: 1024 }, presence: { path: '/api/relay/presence', grace_seconds: 30 } }
    expect(parseManifest({ ...manifest, realtime }, 'm.json')).toEqual({ ...manifest, realtime })
    expect(parseManifest({ ...manifest, realtime: {} }, 'm.json')).toEqual({ ...manifest, realtime: {} })
    expect(() => parseManifest({ ...manifest, realtime: { presence: { path: '/api/relay/presence' } } }, 'm.json')).toThrow('m.json has a realtime that is not { client_events, open_channels, presence }')
    expect(() => parseManifest({ ...manifest, realtime: { client_events: [] } }, 'm.json')).toThrow('m.json has a realtime that is not { client_events, open_channels, presence }')
    expect(() => parseManifest({ ...manifest, realtime: { open_channels: { prefixes: 'sb:' } } }, 'm.json')).toThrow('m.json has a realtime that is not { client_events, open_channels, presence }')
  })

  it('keeps the change model, and refuses one whose resource lacks its columns', () => {
    const orders = { table: { schema: null, name: 'orders' }, key: ['id'], tenant: 'organization_id', personal: ['owner_id'] }
    const changes = { resources: { orders, lines: { table: { schema: 'sales', name: 'lines' }, key: ['order_id', 'line'], tenant: null, personal: [] } } }
    expect(parseManifest({ ...manifest, changes }, 'm.json')).toEqual({ ...manifest, changes })
    expect(() => parseManifest({ ...manifest, changes: { resources: { orders: { ...orders, tenant: undefined } } } }, 'm.json')).toThrow("m.json has a changes that is not { resources } with each resource's table, key, tenant and personal columns")
    expect(() => parseManifest({ ...manifest, changes: { resources: { orders: { ...orders, table: 'orders' } } } }, 'm.json')).toThrow('m.json has a changes that is not { resources }')
  })

  it("keeps the config module's SHA-256, and refuses anything else as it", () => {
    const access = 'ab'.repeat(32)
    expect(parseManifest({ ...manifest, access }, 'm.json')).toEqual({ ...manifest, access })
    expect(() => parseManifest({ ...manifest, access: 'AB'.repeat(32) }, 'm.json')).toThrow('m.json has an access that is no SHA-256 in hex')
    expect(() => parseManifest({ ...manifest, access: 1 }, 'm.json')).toThrow('m.json has an access that is no SHA-256 in hex')
  })

  it('keeps when the bundle and its shell were built', () => {
    const built = { ...manifest, builtAt: 1_800_000_000_000, shell: { ...shell, builtAt: 1_700_000_000_000 } }
    expect(parseManifest(built, 'm.json')).toEqual(built)
  })

  it('refuses another version and missing or malformed fields', () => {
    expect(() => parseManifest({ ...manifest, version: 2 }, 'm.json')).toThrow('m.json is not a version 3 bundle manifest; rebuild it with `protobase build`')
    expect(() => parseManifest(null, 'm.json')).toThrow('not a version 3 bundle manifest')
    expect(() => parseManifest({ ...manifest, api: '/api' }, 'm.json')).toThrow('m.json needs server, public, spa and theme paths and an api list')
    expect(() => parseManifest({ ...manifest, plugins: [{ ...plugin, api: '1' }] }, 'm.json')).toThrow('m.json needs a plugins list, each with a name, path and api')
    expect(() => parseManifest({ ...manifest, shell: { ...shell, paths: '/assets' } }, 'm.json')).toThrow('m.json needs a shell with its protobase version, pluginApi and paths')
    expect(() => parseManifest({ ...manifest, native: { '@capacitor/core': 8 } }, 'm.json')).toThrow('m.json has a native that is not a map of package names to versions')
    expect(() => parseManifest({ ...manifest, mobile: {} }, 'm.json')).toThrow('m.json has a mobile that is not { appId, plugins, push } with an app id, a map of package names to versions and true or false')
    expect(() => parseManifest({ ...manifest, mobile: { appId: 1, plugins: {} } }, 'm.json')).toThrow('m.json has a mobile that is not { appId, plugins, push }')
    expect(() => parseManifest({ ...manifest, mobile: { plugins: {}, push: 'true' } }, 'm.json')).toThrow('m.json has a mobile that is not { appId, plugins, push }')
    expect(() => parseManifest({ ...manifest, builtAt: '1800000000000' }, 'm.json')).toThrow('m.json has a builtAt that is no time in ms')
    expect(() => parseManifest({ ...manifest, builtAt: -1 }, 'm.json')).toThrow('m.json has a builtAt that is no time in ms')
    expect(() => parseManifest({ ...manifest, shell: { ...shell, builtAt: 1.5 } }, 'm.json')).toThrow('m.json needs a shell with its protobase version, pluginApi and paths')
    expect(() => parseManifest({ ...manifest, nodeModules: true }, 'm.json')).toThrow('m.json has a nodeModules that is no path')
    expect(() => parseManifest({ ...manifest, migrations: ['001.sql'] }, 'm.json')).toThrow('m.json has a migrations that is no path')
  })

  it('reads protobase.bundle.json from a bundle folder', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'protobase-manifest-'))
    await writeFile(path.join(dir, manifestFile), JSON.stringify(manifest))
    expect(await readManifest(dir)).toEqual(manifest)
    await rm(dir, { recursive: true, force: true })
  })
})
