import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import type { Rolldown } from 'tsdown'

/** Reads a package's ES declaration where its exports name the CommonJS one beside it, as Zod's do: only that one can be bundled. */
export const moduleTypes: Rolldown.Plugin = {
  name: 'module-types',
  load: {
    order: 'pre',
    filter: { id: /\.d\.cts$/ },
    handler(id) {
      const module = id.replace(/\.d\.cts$/, '.d.ts')
      return existsSync(module) ? readFile(module, 'utf8') : undefined
    },
  },
}
