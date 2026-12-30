import { defineConfig } from 'tsdown'
import { libraryBuild } from '../../scripts/library-build'

const entries = ['src/index.ts', 'src/auth-store.ts', 'src/config-exports.ts', 'src/email.ts', 'src/function-app.ts', 'src/storage.ts', 'src/tcp-bridge.ts', 'src/template.ts', 'src/tools.ts', 'src/notifications.ts', 'src/internal.ts', 'src/internal/*.ts', 'src/mobile-release.ts', 'src/vapid.ts']

// Keep the root's static dependencies together even where a startup entry shares them.
// Dynamic imports such as createAdmin stay separate.
export default defineConfig(libraryBuild(entries).map((build) => ({
  ...build,
  deps: { neverBundle: ['#schedule-parser'] },
  ...(!build.unbundle && {
    outputOptions: {
      ...build.outputOptions,
      codeSplitting: { groups: [{ name: 'definitions', test: /[/\\]src[/\\]index\.ts$/, includeDependenciesRecursively: true }] },
    },
  }),
})))
