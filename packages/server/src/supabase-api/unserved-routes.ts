import { Hono } from 'hono'
import { apiKeyVariables } from '../api-keys/api-key-settings'
import { errorBody, GoTrueError } from '../gotrue/errors'
import { errorResponse as restResponse } from '../rest/respond'
import { restError } from '../rest/rest-error'
import { errorResponse as storageResponse, StorageError } from '../storage/storage-error'
import { supabaseApiKey } from './supabase-api-settings'

/** Why the app does not serve a part of `/api/sb`, and the setting that would make it. */
export type Unserved = { message: string; hint: string }

/** The API is off: no setting turned it on, whatever API keys the app has. */
export const apiOff: Unserved = {
  message: 'The Supabase-compatible API is not enabled in this app',
  hint: `Set ${supabaseApiKey}: true in protobase.config.ts to serve /api/sb, or ${supabaseApiKey}: { rpc: ['function_name'] } to let rpc() call those functions of the public schema too`,
}

/** The API is on, but the app has no key to admit requests by. */
export const noApiKey: Unserved = {
  message: 'The Supabase-compatible API needs an API key, which this app does not have',
  hint: `Set apiKeys in protobase.config.ts, or ${apiKeyVariables.publishable_key} or ${apiKeyVariables.secret_key} in the app's environment`,
}

const text = ({ message, hint }: Unserved) => `${message}: ${hint}`

/**
 * Answers every request under the parts of `/api/sb` named by `parts` (`rest`, `realtime`, `storage`, `auth`,
 * `functions`), or under all of it without them, with `unserved` in the shape that part's client reads: PostgREST's
 * error for `from()` and `rpc()`, Storage's for `storage`, GoTrue's for `auth`, and `{ code, message }` for the others.
 */
export const unservedRoutes = (unserved: Unserved, parts?: readonly string[]) => {
  const app = new Hono()
  const served = (part: string) => !parts || parts.includes(part)
  if (served('rest')) app.all('/rest/v1/*', () => restResponse(restError(404, 'PGRST125', unserved.message, null, unserved.hint)))
  if (served('storage')) app.all('/storage/v1/*', () => storageResponse(new StorageError(404, 'NotFound', 'not_found', text(unserved))))
  if (served('auth')) app.all('/auth/v1/*', (c) => c.json(errorBody(new GoTrueError(404, 'not_found', text(unserved))), 404))
  const others = ['realtime', 'functions'].filter(served)
  for (const part of others) app.all(`/${part}/v1/*`, (c) => c.json({ code: 'NOT_FOUND', message: text(unserved) }, 404))
  if (!parts) app.all('/*', (c) => c.json({ code: 'NOT_FOUND', message: text(unserved) }, 404))
  return app
}
