import { CompiledQuery, type DatabaseConnection, type QueryResult } from 'kysely'
import { withParametersEncoded } from './batch-parameters'

/** How a batch's transaction opens: read-only or not, the statement timeout, and settings such as a caller's claims. */
export type Framing = { readOnly: boolean; timeoutMs?: number; settings?: Record<string, string> }

const begin = (framing: Framing) => CompiledQuery.raw(framing.readOnly ? 'start transaction read only' : 'begin')

// Every setting is transaction-local (set_config's `true`), so it goes with the commit or rollback and the next use of
// the pooled connection starts clean.
const settingsQuery = (framing: Framing) => {
  const all = Object.entries({ ...(framing.timeoutMs !== undefined && { statement_timeout: String(framing.timeoutMs) }), ...framing.settings })
  if (all.length === 0) return []
  const calls = all.map((_, i) => `set_config($${i * 2 + 1}, $${i * 2 + 2}, true)`)
  return [CompiledQuery.raw(`select ${calls.join(', ')}`, all.flat())]
}

const commit = CompiledQuery.raw('commit')

/**
 * Sends `queries` as one transaction in one write: its begin, its settings, every query and the commit, without
 * waiting in between, so on a pipelining connection (node-postgres `pipeline: true`) it takes one round trip. Postgres
 * runs them in order; once one fails, it refuses the rest (25P02) and answers the commit with a rollback, so either all
 * of them apply or none. The batch then fails with the first error, the one that caused it. Returns each query's
 * result, in order. A query the driver fails before sending it reaches no Postgres error and would leave the commit to
 * keep what came before it, so the parameters whose conversion can fail that way are converted before anything is sent.
 */
export const sendBatch = async (connection: DatabaseConnection, framing: Framing, queries: readonly CompiledQuery[]) => {
  const encoded = queries.map(withParametersEncoded)
  const statements = [begin(framing), ...settingsQuery(framing), ...encoded, commit]
  // Each executeQuery hands its statement to the client before it awaits, so they all go out together, in order.
  const settled = await Promise.allSettled(statements.map((statement) => connection.executeQuery<unknown>(statement)))
  const failed = settled.find((outcome) => outcome.status === 'rejected')
  if (failed) throw failed.reason
  const first = statements.length - queries.length - 1
  return settled.slice(first, first + queries.length).map((outcome) => (outcome as PromiseFulfilledResult<QueryResult<unknown>>).value)
}
