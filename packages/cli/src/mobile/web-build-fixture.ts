import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { manifestFile } from '../bundle/manifest'

/** A deploy bundle's manifest, as protobase build writes it. */
export const bundleManifest = ({ builtAt = 1_800_000_000_000 }: { builtAt?: number } = {}) => ({
  version: 3,
  builtAt,
  server: 'protobase.config.js',
  public: 'public',
  api: ['/api'],
  spa: 'index.html',
  theme: 'protobase.theme.css',
  shell: { protobase: '0.14.2', paths: ['index.html'], builtAt },
  icons: { favicon: false, png: [] },
  native: {},
  changes: { resources: {} },
  access: '00'.repeat(32),
})

/** A stand-in for protobase build: a bundle of a manifest and an index.html, built at `builtAt` when given. */
export const fakeWebBuild =
  (time: { builtAt?: number } = {}) =>
  async ({ outDir }: { outDir: string }) => {
    mkdirSync(path.join(outDir, 'public'), { recursive: true })
    writeFileSync(path.join(outDir, manifestFile), JSON.stringify(bundleManifest(time)))
    writeFileSync(path.join(outDir, 'public', 'index.html'), '<!doctype html><head></head>')
  }
