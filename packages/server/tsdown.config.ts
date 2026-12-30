import { defineConfig } from 'tsdown'
import { libraryBuild } from '../../scripts/library-build'

export default defineConfig(libraryBuild(['src/index.ts', 'src/auth-store.ts', 'src/config-exports.ts', 'src/email.ts', 'src/function-app.ts', 'src/tcp-bridge.ts', 'src/template.ts', 'src/tools.ts', 'src/notifications.ts', 'src/internal.ts', 'src/internal/*.ts', 'src/mobile-release.ts', 'src/vapid.ts']))
