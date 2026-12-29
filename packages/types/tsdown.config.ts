import { defineConfig } from 'tsdown'
import { entries } from './build/entries'
import { finish } from './build/finish'
import { bundledFrom } from './build/licenses'
import { moduleTypes } from './build/module-types'

// The packages whose types are bundled. Any other stays an import, on which the build fails unless the package types it
// too (build/finish.ts), so no declaration of a library the server only uses gets in unseen.
const bundledPackages = ['@protobase', '@modelcontextprotocol', 'aip-parsers', 'hono', 'jose', 'kysely', 'zod'].join('|')

// Declarations only. The tsconfig is at the repository's root, since the compiler writes no declaration of a file
// outside its tsconfig's folder. Only types are left, so no import is kept for what loading it would do.
export default defineConfig({
  entry: entries,
  tsconfig: '../../tsconfig.types.json',
  dts: { generator: 'tsgo', emitDtsOnly: true },
  fixedExtension: false,
  deps: {
    alwaysBundle: [new RegExp(`^(${bundledPackages})(/|$)`)],
    neverBundle: [new RegExp(`^(?!(${bundledPackages})(/|$))[@a-z]`)],
    onlyBundle: false,
  },
  inputOptions: { treeshake: { moduleSideEffects: false } },
  plugins: [moduleTypes, bundledFrom],
  hooks: { 'build:done': ({ options }) => finish(options.outDir) },
})
