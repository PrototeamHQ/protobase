/** Where the Supabase-compatible endpoints live, below the app's origin: supabase-js takes `<origin>/api/sb` as its URL. */
export const supabasePath = '/api/sb'

/** The PostgREST-compatible API of `from()` and `rpc()`. */
export const restPath = `${supabasePath}/rest/v1`

/** Supabase Realtime's path, where the app answers only the relay join and the broadcast API. */
export const realtimePath = `${supabasePath}/realtime/v1`

/** Where a supabase-js page's relay socket joins a topic's channel, which the app authorizes. */
export const relayJoinPath = `${realtimePath}/relay/join`

/** The Storage-compatible API of `storage`. */
export const storagePath = `${supabasePath}/storage/v1`

/** Where `functions.invoke` calls a function: `<origin>/api/sb/functions/v1/<name>`. */
export const supabaseFunctionsPath = `${supabasePath}/functions/v1`
