/**
 * The Supabase-compatible API at `/api/sb`, for supabase-js: off unless the app turns it on. `true` serves it with
 * `rpc()` calling no function; `{ rpc: [...] }` lets `rpc()` call the functions of the `public` schema named there,
 * still under their grants and the caller's role. Every other name answers as a function that does not exist.
 */
export type SupabaseApiOptions = boolean | { rpc?: string[] }

/** The API, when the app serves it: the functions `rpc()` may call, by name. */
export type SupabaseApi = { rpc: ReadonlySet<string> }

/** The config key that turns the API on, which the errors of an app without it name. */
export const supabaseApiKey = 'supabaseApi'

/** The API's settings, `undefined` when it is off. A name in `rpc` that is not one stops the server at startup. */
export const supabaseApiSettings = (option: SupabaseApiOptions | undefined): SupabaseApi | undefined => {
  if (!option) return
  const rpc = option === true ? [] : (option.rpc ?? [])
  // Any other text is a name: Postgres takes spaces, and any other character, in a quoted identifier.
  const wrong = rpc.filter((name) => typeof name !== 'string' || name === '')
  if (wrong.length > 0) throw new Error(`${supabaseApiKey}.rpc names functions of the public schema by name; these are not one: ${wrong.map((name) => JSON.stringify(name)).join(', ')}`)
  return { rpc: new Set(rpc) }
}
