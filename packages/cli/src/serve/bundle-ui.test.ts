import { describe, expect, it } from 'vitest'
import type { BundleLayout } from '../bundle/manifest'
import { bundleUi } from './bundle-ui'

describe('bundleUi', () => {
  it("names the bundle's plugins on the app's origin, and the field types they register with the storage types each shows", () => {
    const manifest: BundleLayout = {
      version: 3,
      server: 'protobase.config.js',
      public: 'public',
      spa: 'index.html',
      api: ['/api'],
      theme: 'protobase.theme.css',
      plugins: [
        { name: 'crm', path: 'plugins/crm/plugin.json', api: 1, fields: { phone: ['text'] } },
        { name: 'app', path: 'plugins/app/plugin.json', api: 1, fields: { rating: ['integer', 'decimal'] } },
      ],
      shell: { protobase: '0.12.0', pluginApi: 1, paths: ['/index.html', '/assets'] },
    }
    expect(bundleUi(manifest)).toEqual({ plugins: ['/plugins/crm/plugin.json', '/plugins/app/plugin.json'], fieldTypes: { phone: ['text'], rating: ['integer', 'decimal'] }, access: '', frames: {} })
    // The config module's SHA-256 the live tokens' access id is bound to.
    expect(bundleUi({ ...manifest, access: 'ab'.repeat(32) }).access).toBe('ab'.repeat(32))
    const icons = { favicon: true, png: ['icon192' as const, 'appleTouch' as const] }
    expect(bundleUi({ ...manifest, icons }).icons).toEqual(icons)
    // Each frame's page on the app's origin, with the SHA-256 the app checks it by
    const sha256 = 'cd'.repeat(32)
    expect(bundleUi({ ...manifest, frames: { SystemMap: { file: 'frames/SystemMap.cdcdcdcdcdcd.html', sha256 } } }).frames).toEqual({ SystemMap: { src: '/frames/SystemMap.cdcdcdcdcdcd.html', sha256 } })
  })
})
