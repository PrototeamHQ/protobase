import { defineConfig } from 'tsdown'
import { writeHostModulesFile } from './src/serve/host-modules-file'

// dev/entry.ts, dev/api-support.ts and serve/main.ts are not imported: Vite loads them by path (see dev/api-process.ts and
// build/serve-runtime.ts), dev/api-process.ts runs in a process of its own (see dev/api-child.ts), Bun preloads
// run/preload.ts into a script (see run/run-script.ts), serve/host-libraries/index.cts requires the two beside it and bin/protobase.mjs imports hand-over.ts. As entries they keep
// every export. After the build, dist/ also gets host-modules.json, published as `@protobase/cli/host-modules.json`.
// The CLI's aliases, such as `#server-email` for @protobase/server/email (see serve/host-modules.ts), stay imports, as
// the packages they name do.
export default defineConfig([{
  entry: ['src/index.ts', 'src/runner.ts', 'src/project-auth.ts', 'src/operations.ts', 'src/create.ts', 'src/postgres/index.ts', 'src/scaffold-api.ts', 'src/dev/entry.ts', 'src/dev/api-support.ts', 'src/dev/api-process.ts', 'src/serve/main.ts', 'src/serve/host-libraries/mcp-sdk.ts', 'src/serve/host-libraries/react-email-render.ts', 'src/run/preload.ts', 'src/hand-over.ts'],
  unbundle: true,
  fixedExtension: false,
  dts: true,
  deps: { neverBundle: [/^#/, /\/host-libraries\/index\.cjs$/] },
  hooks: { 'build:done': ({ options }) => writeHostModulesFile(options.outDir) },
}, {
  // CommonJS beside the rest, imported by serve/host-modules.js.
  entry: { 'serve/host-libraries/index': 'src/serve/host-libraries/index.cts' },
  format: 'cjs',
  dts: false,
  clean: false,
  deps: { neverBundle: [/^\.\//] },
  inputOptions: { makeAbsoluteExternalsRelative: false },
}])
