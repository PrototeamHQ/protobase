import * as react from 'react'
import * as jsxRuntime from 'react/jsx-runtime'
import type { InternalClient } from './internal-client'
import * as ui from './index'

// The hosting platform's own client code, which the server names in the shell's page when the platform configures it
// for the app (`PROTOBASE_INTERNAL_CLIENT` in the server's own environment): a module the shell imports at start, that
// reads the shell's own React, JSX runtime and @protobase/ui/internal exports from `internalShellKey` on `globalThis`,
// so its components draw in the shell's tree, contexts and query client. An app's page names none.

/** The `<meta name>` the server puts in the shell's page, its content the module's path. */
export const internalClientMeta = 'protobase-internal-client'

/** Where on `globalThis` the module finds what it draws with (`InternalShell`). */
export const internalShellKey = Symbol.for('protobase.internal.shell')

/** The one path the server serves the module at: named by its content's hash, on the app's own origin. */
const modulePath = /^\/-\/internal-client\.[0-9a-f]{12}\.js$/

const internalShell = { react, jsxRuntime, ui }

/** What the module draws with: the shell's `react`, `react/jsx-runtime` and `@protobase/ui/internal`. */
export type InternalShell = typeof internalShell

type ImportModule = (url: string) => Promise<{ default?: unknown }>

/**
 * The client code the shell's page names, none when it names none. A name that is not the server's path, or a module
 * whose default export is no object, is refused: the page shows the app without it.
 */
export const loadInternalClient = async (page: Document, origin: string, importModule: ImportModule = (url) => import(/* @vite-ignore */ url)): Promise<InternalClient> => {
  const named = page.querySelector(`meta[name="${internalClientMeta}"]`)?.getAttribute('content')
  if (!named) return {}
  if (!modulePath.test(named)) throw new Error(`The page names ${named} as the platform's client code, which is not the path the server serves it at`)
  ;(globalThis as Record<symbol, unknown>)[internalShellKey] = internalShell
  const loaded = (await importModule(new URL(named, origin).href)).default
  if (typeof loaded !== 'object' || loaded === null) throw new Error("The platform's client code has no defineInternalClient(...) as its default export")
  return loaded as InternalClient
}
