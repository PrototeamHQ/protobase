import path from 'node:path'
import { build } from 'tsdown'
import { entries } from './entries'

/**
 * Bundles the declarations in `bundle` once more into `dist`, with only what the entries reach. The first pass keeps all
 * of a library a declaration names as `import("better-auth").User`, as the compiler writes a type its source does not
 * import: it is a namespace there, which only a pass over its own output sees unused.
 */
export const dropUnreached = (bundle: string, dist: string) =>
  build({
    config: false,
    entry: Object.fromEntries(Object.keys(entries).map((name) => [name, path.join(bundle, `${name}.d.ts`)])),
    outDir: dist,
    clean: false,
    hash: false,
    fixedExtension: false,
    logLevel: 'warn',
    dts: { generator: 'oxc', dtsInput: true, emitDtsOnly: true },
    deps: { neverBundle: [/^[@a-z]/] },
    inputOptions: { treeshake: { moduleSideEffects: false } },
  })
