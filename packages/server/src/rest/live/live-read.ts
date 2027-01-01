import type { Db } from '@protobase/query'
import type { Caller } from '../../api-keys/resolve-caller'
import type { Entry } from '../../registry'
import { snapshotReadTransaction } from '../../transactions'
import { callerSettings } from '../caller-settings'
import type { Filter } from '../parse-filter'
import { applySettings, type RestDeps } from '../rest-context'
import { callerUnavailable, headerJson, liveUnavailableHeader } from './live-unavailable'
import { callerSubject, mintLive, planLive } from './rest-live-token'

/** The response header of a live read's `LiveColumns`, as JSON. */
export const liveColumnsHeader = 'Protobase-Live-Columns'

/**
 * A read with `Prefer: live`: `read` runs in one REPEATABLE READ transaction with the token's mint, as the caller, so
 * the token's snapshot is the rows'. Its headers carry the token, `Protobase-Live` with `Preference-Applied: live`, or
 * why there is none, `Protobase-Live-Unavailable`, and, once the table was read, its key and the caller's columns'
 * types in `Protobase-Live-Columns` (see `LiveColumns`), so a client reads the change stream's text, or diffs a table it
 * reads again in place of a token by its key. An app without the relay, whose key seals tokens, gives none.
 */
export const readLive = async <T>(deps: Pick<RestDeps, 'db' | 'statementTimeoutMs' | 'actorSetting' | 'liveTokens'>, caller: Caller, entry: Entry, filters: readonly Filter[], read: (trx: Db) => Promise<T>) => {
  const table = `public.${entry.model.table.name}`
  const tokens = deps.liveTokens
  const subject = tokens ? await callerSubject(tokens, caller, table) : { unavailable: callerUnavailable(table, 'the app has no realtime relay, whose key seals live tokens', 'Set realtime.relay in the app’s config.') }
  const { rows, live, shape } = await snapshotReadTransaction(deps.db, deps.statementTimeoutMs, async (trx) => {
    const plan = 'unavailable' in subject ? subject : await planLive(trx, entry, caller.role)
    const seal = 'unavailable' in subject || 'unavailable' in plan ? undefined : await tokens!.prepareRows(trx, subject)
    await applySettings(trx, callerSettings(caller, deps.actorSetting))
    const live = 'unavailable' in plan ? plan : await mintLive(trx, plan, filters, seal)
    return { rows: await read(trx), live, shape: 'shape' in plan ? plan.shape : undefined }
  })
  const headers: Record<string, string> = 'token' in live ? { 'Preference-Applied': 'live', 'Protobase-Live': live.token } : { [liveUnavailableHeader]: headerJson(live.unavailable) }
  return { rows, headers: { ...headers, ...(shape && { [liveColumnsHeader]: headerJson(shape) }), Vary: 'Prefer' } }
}
