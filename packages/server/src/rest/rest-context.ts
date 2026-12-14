import { sql } from 'kysely'
import { batchEachQuery } from '@protobase/query'
import type { Context } from 'hono'
import type { Db } from '@protobase/query'
import { callerActor } from '../api-keys/caller-settings'
import type { Caller } from '../api-keys/resolve-caller'
import type { AuthStoreTables } from '../better-auth/auth-tables'
import { wakeDispatch } from '../changes/actor'
import type { Deps } from '../deps'
import { writeTransaction } from '../transactions'
import { callerSettings } from './caller-settings'
import { restError } from './rest-error'

export type RestEnv = { Variables: { caller: Caller } }

export type RestDeps = Pick<Deps, 'db' | 'registry' | 'statementTimeoutMs' | 'guard' | 'actorSetting' | 'liveTokens'> & {
  /** The auth store's tables under the names the app gives them, which no request reaches, whatever resource is over them. */
  storeTables?: AuthStoreTables
  /** The functions of the `public` schema `rpc()` may call (`supabaseApi.rpc`); any other answers as one that does not exist. */
  rpc: ReadonlySet<string>
}

/**
 * Runs `work` in one transaction as the request's caller (see `callerSettings`), under the statement timeout;
 * read-only for a read, so a function that writes fails as on PostgREST.
 */
export const asCaller = async <T>(deps: RestDeps, c: Context<RestEnv>, readOnly: boolean, work: (trx: Db) => Promise<T>) => {
  const caller = c.get('caller')
  const settings = callerSettings(caller, deps.actorSetting)
  if (readOnly) return batchEachQuery(deps.db, { readOnly: true, timeoutMs: deps.statementTimeoutMs, settings }, work)
  const result = await writeTransaction(deps.db, deps.statementTimeoutMs, work, settings, callerActor(caller))
  wakeDispatch(deps)
  return result
}

/** Sets the caller's settings in a transaction opened as the app, such as a live read's after it read the catalog. */
export const applySettings = async (trx: Db, settings: Record<string, string>) => {
  const entries = Object.entries(settings)
  if (entries.length === 0) return
  await sql`select ${sql.join(entries.map(([name, value]) => sql`set_config(${name}, ${value}, true)`))}`.execute(trx)
}

/** The request's query parameters in order, decoded as `URLSearchParams` decodes them. */
export const queryParams = (c: Context) => [...new URL(c.req.url).searchParams]

/** The JSON body; `empty` when there is none, as a function called without arguments may send. Invalid JSON is PGRST102. */
export const readBody = async (c: Context, empty?: unknown): Promise<unknown> => {
  const text = await c.req.text()
  if (text.trim() === '' && empty !== undefined) return empty
  try {
    return JSON.parse(text)
  } catch (error) {
    if (error instanceof SyntaxError) throw restError(400, 'PGRST102', 'Empty or invalid json')
    throw error
  }
}
