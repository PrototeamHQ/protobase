import path from 'node:path'
import { defineConfig } from 'tsdown'
import { bundledFrom } from '../../scripts/bundled-licenses'
import { entries } from './build/entries'
import { finish } from './build/finish'
import { moduleTypes } from './build/module-types'

// The packages whose types are bundled. Any other stays an import, on which the build fails unless the package types it
// too (build/finish.ts), so no declaration of a library the server only uses gets in unseen.
const bundledPackages = [
  '@protobase', '@better-auth', '@better-fetch', '@img/colour', '@modelcontextprotocol', '@react-email/render', '@simplewebauthn', '@standard-schema',
  'aip-parsers', 'better-auth', 'better-call', 'css-tree', 'hono', 'html-to-text', 'jose', 'kysely', 'nanostores', 'prettier', 'react-email',
  'rou3', 'sharp', 'tailwindcss', 'zod',
].join('|')

const typesOf = (...names: string[]) => Object.fromEntries(names.map((name) => [name, path.join(import.meta.dirname, 'node_modules/@types', name, 'index.d.ts')]))

// Declarations only. The tsconfig is at the repository's root, since the compiler writes no declaration of a file
// outside its tsconfig's folder. Only types are left, so no import is kept for what loading it would do.
export default defineConfig({
  entry: entries,
  outDir: 'dist/bundle',
  clean: ['dist'],
  tsconfig: '../../tsconfig.types.json',
  dts: { generator: 'tsgo', emitDtsOnly: true },
  fixedExtension: false,
  deps: {
    alwaysBundle: [new RegExp(`^(${bundledPackages})(/|$)`)],
    neverBundle: [new RegExp(`^(?!(${bundledPackages})(/|$)|bun:)[@a-z]`)],
    onlyBundle: false,
  },
  inputOptions: {
    treeshake: { moduleSideEffects: false },
    // tsconfig.types.json names the same file for the compiler. The others are packages React Email's
    // declarations import, whose own are in @types.
    resolve: { alias: { 'bun:sqlite': path.join(import.meta.dirname, 'build/bun-sqlite.d.ts'), ...typesOf('css-tree', 'html-to-text') } },
  },
  plugins: [moduleTypes, bundledFrom],
  hooks: { 'build:done': ({ options }) => finish(options.outDir) },
})
