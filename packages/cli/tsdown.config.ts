import { defineConfig } from 'tsdown'
import { writeHostModulesFile } from './src/serve/host-modules-file'

// dev/entry.ts, dev/api-support.ts and serve/main.ts are not imported: Vite loads them by path (see dev/api-process.ts and
// build/serve-runtime.ts), dev/api-process.ts runs in a process of its own (see dev/api-child.ts), Bun preloads
// run/preload.ts into a script (see run/run-script.ts) and bin/protobase.mjs imports hand-over.ts. As entries they keep
// every export. After the build, dist/ also gets host-modules.json, published as `@protobase/cli/host-modules.json`.
// The CLI's aliases, such as `#server-email` for @protobase/server/email (see serve/host-modules.ts), stay imports, as
// the packages they name do. serve/host-libraries/ is copied as it is.
export default defineConfig({
  entry: ['src/index.ts', 'src/runner.ts', 'src/project-auth.ts', 'src/operations.ts', 'src/create.ts', 'src/postgres/index.ts', 'src/scaffold-api.ts', 'src/dev/entry.ts', 'src/dev/api-support.ts', 'src/dev/api-process.ts', 'src/serve/main.ts', 'src/run/preload.ts', 'src/hand-over.ts'],
  unbundle: true,
  fixedExtension: false,
  dts: true,
  deps: { neverBundle: [/^#/, /\/host-libraries\/index\.cjs$/] },
  copy: { from: 'src/serve/host-libraries/*.{js,cjs}', to: 'dist/serve/host-libraries' },
  hooks: { 'build:done': ({ options }) => writeHostModulesFile(options.outDir) },
})
