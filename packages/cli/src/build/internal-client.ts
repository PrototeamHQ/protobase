import { existsSync } from 'node:fs'
import path from 'node:path'
import type { Plugin } from 'vite'
import { uiEntry } from '../project/admin-app'

// The shell's entry imports the client code the hosting platform's own build bundles into it, its top bar's actions
// and what it draws around the signed-out pages, from this id: the module the platform names in the build's
// environment, otherwise an empty one. Apps ship no client code; this is no extension point of theirs.
export const internalClientId = 'virtual:protobase-internal-client'

/** The build's environment variable naming the module, by its path. */
export const internalClientVariable = 'PROTOBASE_INTERNAL_CLIENT'

const empty = `\0${internalClientId}`

// What the bundled module imports of @protobase/ui: the shell's own copy, whose React contexts the app draws with.
const ownInternalEntry = path.join(path.dirname(uiEntry), 'internal', `index${path.extname(uiEntry)}`)

/** The module `env` names to bundle into the shell, by its absolute path; none when it names none. */
export const internalClientEntry = (env: Record<string, string | undefined>) => {
  const named = env[internalClientVariable]
  if (named === undefined || named === '') return
  const file = path.resolve(named)
  if (!existsSync(file)) throw new Error(`${internalClientVariable} names ${file}, which does not exist`)
  return file
}

/** Resolves the shell's import of the bundled client code to `entry`, or to an empty module without one. */
export const internalClientPlugin = (entry?: string): Plugin => ({
  name: 'protobase-internal-client',
  enforce: 'pre',
  config: () => ({ resolve: { alias: [{ find: /^@protobase\/ui\/internal$/, replacement: ownInternalEntry }], dedupe: ['react', 'react-dom'] } }),
  resolveId: (id) => (id === internalClientId ? (entry ?? empty) : undefined),
  load: (id) => (id === empty ? 'export default {}\n' : undefined),
})
