// Preloaded under Bun: writes every file the process loaded, one per line, to LOADED_FILES when it ends.
import { writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const { cache } = createRequire(import.meta.url)
process.on('exit', () => writeFileSync(process.env.LOADED_FILES, Object.keys(cache).join('\n')))
