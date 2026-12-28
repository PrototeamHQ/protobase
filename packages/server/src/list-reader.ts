import type { Compilable, QueryResult } from 'kysely'
import { batchEachQuery, batchTransaction, type Db } from '@protobase/query'

/**
 * How a list's queries reach the database: queries that need nothing of each other's answers all at once (`send`), and
 * work whose queries need an earlier answer, such as the page's rows (`each`).
 */
export type ListReader = {
  send: (queries: Compilable<unknown>[]) => Promise<QueryResult<unknown>[]>
  each: <T>(run: (trx: Db) => Promise<T>) => Promise<T>
}

/**
 * Read-only transactions under `timeoutMs`: `send` is one transaction in one round trip (`batchTransaction`), and
 * every query of `each` is one of its own (`batchEachQuery`).
 */
export const batchReader = (db: Db, timeoutMs: number): ListReader => {
  if (db.isTransaction) return transactionReader(db)
  const framing = { readOnly: true, timeoutMs }
  return {
    send: (queries) => batchTransaction(db, queries, framing),
    each: (run) => batchEachQuery(db, framing, run),
  }
}

/** Every query in the open transaction `trx`, such as one that reads one snapshot. */
export const transactionReader = (trx: Db): ListReader => ({
  send: (queries) => Promise.all(queries.map((query) => trx.executeQuery(query))),
  each: (run) => run(trx),
})
