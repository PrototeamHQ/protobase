import { fileURLToPath } from 'node:url'
import { defineConfig } from 'tsdown'
import { bundledFrom, writeLicenses } from '../../scripts/bundled-licenses'
import { libraryBuild } from '../../scripts/library-build'

const entries = ['src/index.ts', 'src/auth-store.ts', 'src/config-exports.ts', 'src/email.ts', 'src/function-app.ts', 'src/storage.ts', 'src/tcp-bridge.ts', 'src/template.ts', 'src/tools.ts', 'src/notifications.ts', 'src/internal.ts', 'src/internal/*.ts', 'src/mobile-release.ts', 'src/vapid.ts']

// Better Auth's passkey plugin imports the WebAuthn library when it loads. The bundle carries the plugin with our module
// in the library's place, which loads it on first use.
const webauthnOnFirstUse = {
  name: 'webauthn-on-first-use',
  resolveId: {
    // Before tsdown leaves the library, a dependency, as an import
    order: 'pre' as const,
    handler: (id: string, importer?: string) =>
      id === '@simplewebauthn/server' && importer?.includes('/@better-auth/passkey/') ? fileURLToPath(new URL('src/better-auth/webauthn.ts', import.meta.url)) : undefined,
  },
}

// Keep the root's static dependencies together even where a startup entry shares them.
// Dynamic imports such as createAdmin stay separate.
export default defineConfig(libraryBuild(entries).map((build) => ({
  ...build,
  deps: { neverBundle: ['#schedule-parser'], ...(!build.unbundle && { alwaysBundle: ['@better-auth/passkey'], onlyBundle: ['@better-auth/passkey', '@better-auth/utils'] }) },
  ...(!build.unbundle && {
    plugins: [webauthnOnFirstUse, bundledFrom],
    hooks: { 'build:done': ({ options }: { options: { outDir: string } }) => writeLicenses(options.outDir, 'The bundle in this folder includes the packages below.') },
    outputOptions: {
      ...build.outputOptions,
      codeSplitting: { groups: [{ name: 'definitions', test: /[/\\]src[/\\]index\.ts$/, includeDependenciesRecursively: true }] },
    },
  }),
})))
