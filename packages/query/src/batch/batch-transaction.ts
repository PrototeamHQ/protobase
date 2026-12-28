import { isCompilable, type Compilable, type QueryExecutor, type QueryId, type QueryResult } from 'kysely'
import type { Db } from '../db'
import { compileOnly, interactiveRefusal, overProvider, sendingConnection } from './batch-db'
import { sendBatch, type Framing } from './pipelined-batch'

/** One result per query of a batch, typed by its builder: its rows, and how many rows a write changed. */
export type BatchResults<Queries extends readonly Compilable<unknown>[]> = { [K in keyof Queries]: Queries[K] extends Compilable<infer Row> ? QueryResult<Row> : never }

/** A batch's queries: built already, or built by a callback from a database that only builds them. */
export type BatchBuild<Queries extends readonly Compilable<unknown>[]> = Queries | ((db: Db) => Queries)

const refuse = () => {
  throw new Error(interactiveRefusal)
}

const ownDatabase = (db: Db) => {
  if (db.isTransaction) throw new Error('A batch opens its own transaction: give it the database, not a transaction')
}

// The result as `db`'s plugins give it back, as an executed query's would be.
const transformed = async (executor: QueryExecutor, result: QueryResult<unknown>, queryId: QueryId) => {
  let done = result
  for (const plugin of executor.plugins) done = await plugin.transformResult({ queryId, result: done as QueryResult<any> })
  return done
}

/**
 * Runs `build`'s queries as one transaction in one round trip (`sendBatch`): all of them or none. A callback gets a
 * database that only builds queries, and must return them without awaiting: an interactive transaction, which reads,
 * decides in code, then writes, is refused (`interactiveRefusal`). Each result comes back through `db`'s plugins, as
 * Kysely's `db.executeQuery(query)` gives it: a builder keeps its own executor private, so a plugin only it carries,
 * such as one added with its `withPlugin`, shapes its SQL but not its result.
 */
export const batchTransaction = async <const Queries extends readonly Compilable<unknown>[]>(db: Db, build: BatchBuild<Queries>, framing: Framing): Promise<BatchResults<Queries>> => {
  ownDatabase(db)
  const queries: Queries | PromiseLike<unknown> = typeof build === 'function' ? build(compileOnly(db)) : build
  // An async callback: whatever it awaited failed, or ran outside the batch.
  if ('then' in queries && typeof queries.then === 'function') return queries.then(refuse)
  // A query it executed rather than built, such as `db.selectFrom(...).execute()`, which fails with the refusal too.
  if (queries.some((query) => !isCompilable(query))) return Promise.all(queries).then(refuse)
  const executor = db.getExecutor()
  const compiled = queries.map((query) => query.compile())
  const results = await executor.provideConnection((connection) => sendBatch(connection, framing, compiled))
  return (await Promise.all(results.map((result, i) => transformed(executor, result, compiled[i]!.queryId)))) as BatchResults<Queries>
}

/**
 * Runs `run` with `db` where every query is its own one-round-trip transaction with `framing`, such as a read-only one
 * under the statement timeout with a caller's claims, all on one connection of `db`'s pool, held until `run` is done.
 * Queries sent at once, such as by `Promise.all`, are not serialised: their batches follow each other on the wire, in
 * one round trip. Statements share no snapshot, as they would not under READ COMMITTED either, and a pooler in
 * transaction mode holds a server connection only while a batch runs. In an open transaction the queries are part of
 * it, under its own settings.
 */
export const batchEachQuery = <T>(db: Db, framing: Framing, run: (each: Db) => Promise<T>) => {
  if (db.isTransaction) return run(db)
  return db.getExecutor().provideConnection((connection) => {
    const sending = sendingConnection(async (query) => (await sendBatch(connection, framing, [query]))[0] as QueryResult<any>)
    return run(overProvider(db, { provideConnection: (consumer) => consumer(sending) }))
  })
}
