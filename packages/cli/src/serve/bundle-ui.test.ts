import { describe, expect, it } from 'vitest'
import type { BundleLayout } from '../bundle/manifest'
import { bundleUi } from './bundle-ui'

describe('bundleUi', () => {
  it("names the bundle's own icons, its config module's hash and its frames' pages on the app's origin", () => {
    const manifest: BundleLayout = {
      version: 3,
      builtAt: 1_800_000_000_000,
      server: 'protobase.config.js',
      public: 'public',
      spa: 'index.html',
      api: ['/api'],
      theme: 'protobase.theme.css',
      shell: { protobase: '0.12.0', paths: ['/index.html', '/assets'], builtAt: 1_700_000_000_000 },
      icons: { favicon: false, png: [] },
      native: {},
      changes: { resources: {} },
      access: '00'.repeat(32),
    }
    expect(bundleUi(manifest)).toEqual({ icons: { favicon: false, png: [] }, access: '00'.repeat(32), frames: {} })
    // The config module's SHA-256 the live tokens' access id is bound to.
    expect(bundleUi({ ...manifest, access: 'ab'.repeat(32) }).access).toBe('ab'.repeat(32))
    const icons = { favicon: true, png: ['icon192' as const, 'appleTouch' as const] }
    expect(bundleUi({ ...manifest, icons }).icons).toEqual(icons)
    // Each frame's page on the app's origin, with the SHA-256 the app checks it by
    const sha256 = 'cd'.repeat(32)
    expect(bundleUi({ ...manifest, frames: { SystemMap: { file: 'frames/SystemMap.cdcdcdcdcdcd.html', sha256 } } }).frames).toEqual({ SystemMap: { src: '/frames/SystemMap.cdcdcdcdcdcd.html', sha256 } })
  })
})
