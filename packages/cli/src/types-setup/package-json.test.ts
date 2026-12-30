import { describe, expect, it } from 'vitest'
import { typesOnlyManifest } from './package-json'

const none = new Set<string>()

describe('typesOnlyManifest', () => {
  // What the presets list, and a package of the app's own.
  const app = {
    name: 'app',
    scripts: { typecheck: 'protobase types && tsc --noEmit' },
    dependencies: { 'better-auth': '^1.7.12', jose: '^6.2.12', kysely: '^0.29.6', pg: '^8.23.1', postgres: '^3.4.9', react: '^19.3.0', 'react-email': '^6.11.1', sharp: '^0.35.5', stripe: '^22.6.2', zod: '^4.6.5' },
    devDependencies: { '@protobase/cli': '^0.14.0', '@protobase/ui': '^0.14.0', '@types/node': '^22.20.5', '@types/pg': '^8.23.1', '@types/react': '^19.3.0', '@types/ws': '^8.18.2', typescript: '^7.0.2', vitest: '^5.0.3' },
  }

  it("leaves the types package and the app's own packages, and nothing to do the second time", () => {
    const first = typesOnlyManifest(app, '^0.14.2', none)
    expect(first).toEqual({
      manifest: {
        name: 'app',
        scripts: app.scripts,
        dependencies: { stripe: '^22.6.2' },
        devDependencies: { '@protobase/types': '^0.14.2', '@types/ws': '^8.18.2', typescript: '^7.0.2', vitest: '^5.0.3' },
      },
      removed: ['@protobase/cli', '@protobase/ui', '@types/node', '@types/pg', '@types/react', 'better-auth', 'jose', 'kysely', 'pg', 'postgres', 'react', 'react-email', 'sharp', 'zod'],
      kept: [],
      added: true,
    })
    expect(typesOnlyManifest(first.manifest, '^0.14.2', none)).toEqual({ manifest: first.manifest, removed: [], kept: [], added: false })
  })

  it("keeps a package the app's code imports without types in @protobase/types, with its own types, but no framework package", () => {
    const { manifest, kept } = typesOnlyManifest(app, '^0.14.2', new Set(['better-auth', 'react', '@protobase/ui']))
    expect(manifest.dependencies).toEqual({ 'better-auth': '^1.7.12', react: '^19.3.0', stripe: '^22.6.2' })
    expect(Object.keys(manifest.devDependencies)).toEqual(['@protobase/types', '@types/react', '@types/ws', 'typescript', 'vitest'])
    expect(kept).toEqual(['@types/react', 'better-auth', 'react'])
  })

  it('removes the modules package, drops a field it empties, and moves the types package to devDependencies at the range', () => {
    const { manifest } = typesOnlyManifest({ dependencies: { '@protobase/modules': '1.2.3', '@protobase/types': '^0.13.0', stripe: '^22.6.2' }, optionalDependencies: { '@protobase/documents': '*' }, peerDependencies: { '@protobase/config': '*' } }, '^0.14.2', none)
    expect(manifest).toEqual({ dependencies: { stripe: '^22.6.2' }, devDependencies: { '@protobase/types': '^0.14.2' } })
  })
})
