import { Hono, type ErrorHandler } from 'hono'
import { cors } from 'hono/cors'
import { scopedDb, type Db } from '@protobase/query'
import type { AppScope } from '../organization-scope/app-scope'
import type { ApiKeys } from '../api-keys/api-key-settings'
import type { Caller } from '../api-keys/resolve-caller'
import { runInBackground } from '../background-work'
import { notFound, unauthorized } from '../problem'
import { namingTimeouts } from '../statement-timeout'
import { supabaseFunctionsPath } from '../supabase-paths'
import { liveRefresh, type LiveRefresh } from '../live/refresh/live-refresh'
import type { ApiFunction, KeyFunctionContext, ProtectedFunctionOptions } from './define-function'
import { invokeFunction } from './invoke-function'
import { relativeRequest } from './routes'

export type SupabaseFunctionRoutesInput = {
  functions: Record<string, ApiFunction>
  db: Db
  /** The app's organization scope (`appScope`), whose tables these functions' `db` sees none of: their caller is no session. */
  scope: () => Promise<AppScope>
  keys: ApiKeys
  /** The caller of a request's `apikey` header and bearer token (`apiKeyCaller`). */
  caller: (request: Request) => Promise<Caller>
  /** What these functions tell a person's open pages to read again with; without it, an app without the relay, it does nothing. */
  live?: LiveRefresh
  onError: ErrorHandler
}

/**
 * The functions with `supabase: true` again at `/api/sb/functions/v1/<name>`, as Supabase serves Edge Functions. A
 * protected one lets in a request its app's keys admit, as Supabase's `verify_jwt` does, the publishable key alone
 * included, and a public one anyone. Either gets the key-made caller, not the app's session, so neither may have
 * `roles`, `capability` or `strongSignIn`: that stops startup. As on Supabase, the function sees the path from its name on,
 * `/<name>/more/parts`, and a CORS preflight, which carries no key, reaches it unchecked. Every other function is a 404
 * here, and none of its code runs.
 */
export const supabaseFunctionRoutes = ({ functions, db, scope, keys, caller, live = liveRefresh(undefined), onError }: SupabaseFunctionRoutesInput) => {
  const app = new Hono().basePath(supabaseFunctionsPath)
  app.onError(onError)
  const hasKeys = keys.publishable !== undefined || keys.secret !== undefined

  for (const [name, fn] of Object.entries(functions)) {
    const { options } = fn
    if (options.supabase !== true) {
      app.all(`/${name}/*`, () => {
        throw notFound(`The function "${name}" answers at /api/functions/${name} only: give it supabase: true to answer here too`)
      })
      continue
    }
    // Any value counts, `roles: []` and `capability: ''` too, and on a public function forced past the types.
    const { roles, capability, strongSignIn } = options as ProtectedFunctionOptions
    const gated = roles !== undefined ? 'roles' : capability !== undefined ? 'a capability' : strongSignIn !== undefined ? 'strongSignIn' : undefined
    if (gated) throw new Error(`The function "${name}" has supabase: true and ${gated}, which /api/sb/functions/v1 cannot check: drop one`)
    if (options.cors) app.use(`/${name}/*`, cors(options.cors))
    // As background work, with the long queries a function asked for; a query the database stopped names the call.
    const limit = { kind: options.longQueries ? 'long' : 'database' } as const
    app.all(`/${name}/*`, (c) => runInBackground(() => namingTimeouts(`${c.req.method} ${c.req.path}`, limit, async () => {
      const request = relativeRequest(c.req.raw, supabaseFunctionsPath)
      if (options.public || c.req.method === 'OPTIONS') {
        let resolved: Promise<Caller> | undefined
        const context: KeyFunctionContext = { name, db: scopedDb(db, (await scope()).tables, undefined), caller: () => (resolved ??= caller(c.req.raw)), live }
        return invokeFunction(name, fn, request, context)
      }
      if (!hasKeys) throw unauthorized('This app has no keys, so only its public functions answer here')
      const resolved = await caller(c.req.raw)
      return invokeFunction(name, fn, request, { name, db: scopedDb(db, (await scope()).tables, undefined), caller: async () => resolved, live })
    }), { longQueries: options.longQueries }))
  }
  app.all('/*', (c) => {
    throw notFound(`There is no function at ${c.req.path}`)
  })
  return app
}
