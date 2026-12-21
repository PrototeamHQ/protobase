import { existsSync } from 'node:fs'
import path from 'node:path'
import type { Plugin } from 'vite'
import { uiEntry } from '../project/admin-app'

// The shell's entry imports the client code the hosting platform bundles into the shell it serves, its top bar's
// actions and what it draws around the signed-out pages, from this id: the module the platform names when it builds
// that shell itself (`build-shell`), otherwise an empty one. `protobase build` of an app always takes the empty one, so
// apps ship no client code; this is no extension point of theirs.
export const internalClientId = 'virtual:protobase-internal-client'

const empty = `\0${internalClientId}`

// What the bundled module imports of @protobase/ui: the shell's own copy, whose React contexts the app draws with.
const ownInternalEntry = path.join(path.dirname(uiEntry), 'internal', `index${path.extname(uiEntry)}`)

/** The module to bundle into the shell, as `build-shell --internal-client` names it: an absolute path that exists. */
export const internalClientFile = (named: string) => {
  if (!path.isAbsolute(named)) throw new Error(`--internal-client takes an absolute path, not ${named}`)
  if (!existsSync(named)) throw new Error(`--internal-client names ${named}, which does not exist`)
  return named
}

/** Resolves the shell's import of the bundled client code to `entry`, or to an empty module without one. */
export const internalClientPlugin = (entry?: string): Plugin => ({
  name: 'protobase-internal-client',
  enforce: 'pre',
  config: () => ({ resolve: { alias: [{ find: /^@protobase\/ui\/internal$/, replacement: ownInternalEntry }], dedupe: ['react', 'react-dom'] } }),
  resolveId: (id) => (id === internalClientId ? (entry ?? empty) : undefined),
  load: (id) => (id === empty ? 'export default {}\n' : undefined),
})
