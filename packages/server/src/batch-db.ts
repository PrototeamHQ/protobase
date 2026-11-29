import { Kysely, type ConnectionProvider, type DatabaseConnection, type Dialect, type Driver } from 'kysely'
import type { Db } from '@protobase/query'

/** What refusing an interactive transaction says: what to use instead. */
export const interactiveRefusal =
  'Interactive transactions are refused: a transaction is a list of query builders, built up front and sent at once. Build them without awaiting, or use one statement, a stored procedure or trigger, or a write that checks an ETag'

const refuse = () => {
  throw new Error(interactiveRefusal)
}

// A database made from another's executor has no driver or dialect of its own: opening a transaction or connection on
// it, or on a database it makes (`withSchema` and the like), is refused.
const refusingDriver: Driver = {
  init: async () => {},
  acquireConnection: refuse,
  beginTransaction: refuse,
  commitTransaction: refuse,
  rollbackTransaction: refuse,
  releaseConnection: refuse,
  destroy: refuse,
}

const refusingDialect: Dialect = { createDriver: refuse, createQueryCompiler: refuse, createAdapter: refuse, createIntrospector: refuse }

class BatchDb extends Kysely<any> {
  override transaction(): never {
    return refuse()
  }

  override startTransaction(): never {
    return refuse()
  }

  override connection(): never {
    return refuse()
  }

  override get isTransaction() {
    return true
  }
}

/** `db`'s compiler and plugins over `provider`: its queries reach the database only as `provider` sends them. */
export const overProvider = (db: Db, provider: ConnectionProvider): Db =>
  new BatchDb({ config: { dialect: refusingDialect }, driver: refusingDriver, dialect: refusingDialect, executor: db.getExecutor().withConnectionProvider(provider) })

const refusingProvider: ConnectionProvider = { provideConnection: refuse }

/** `db` for building queries only: executing one, which would mean awaiting it, is refused. */
export const compileOnly = (db: Db) => overProvider(db, refusingProvider)

/** A connection whose every query is sent as `send` sends it; streaming is refused, as pipelining refuses cursors. */
export const sendingConnection = (send: DatabaseConnection['executeQuery']): DatabaseConnection => ({
  executeQuery: send,
  streamQuery: () => {
    throw new Error('Streaming a query is not supported: a pipelined connection refuses cursors')
  },
})
