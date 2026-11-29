import { Kysely, WithSchemaPlugin, type ConnectionProvider, type DatabaseConnection, type Dialect, type Driver, type KyselyPlugin, type QueryExecutor } from 'kysely'
import type { Db } from '../db'

/** What refusing an interactive transaction says: what to use instead. */
export const interactiveRefusal =
  'Interactive transactions are refused: a transaction is a list of query builders, built up front and sent at once. Build them without awaiting, or use one statement, a stored procedure or trigger, or a write that checks an ETag'

const refuse = () => {
  throw new Error(interactiveRefusal)
}

// A database made from another's executor has no driver or dialect of its own: opening a transaction or connection on
// it is refused.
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

/**
 * What a database that guards what it makes, such as the scoped database, gives to guard a database made from its
 * executor over another provider (`overProvider`) as well.
 */
export const guardOf = Symbol('protobase.guardOf')

type Guarding = { [guardOf]?: (db: Db) => Db }

// A batch's database, and every database it makes (`withSchema` and the like), which Kysely would make plain: each is
// a transaction already, so a batch of its own is refused, and so is opening a transaction or connection on it.
class BatchDb extends Kysely<any> {
  constructor(executor: QueryExecutor) {
    super({ config: { dialect: refusingDialect }, driver: refusingDriver, dialect: refusingDialect, executor })
  }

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

  override withPlugin(plugin: KyselyPlugin) {
    return new BatchDb(this.getExecutor().withPlugin(plugin))
  }

  override withoutPlugins() {
    return new BatchDb(this.getExecutor().withoutPlugins())
  }

  override withSchema(schema: string) {
    return new BatchDb(this.getExecutor().withPluginAtFront(new WithSchemaPlugin(schema)))
  }

  override $extendTables() {
    return new BatchDb(this.getExecutor())
  }

  override $omitTables() {
    return new BatchDb(this.getExecutor())
  }

  override $pickTables() {
    return new BatchDb(this.getExecutor())
  }

  override withTables() {
    return new BatchDb(this.getExecutor())
  }
}

/** `db`'s compiler and plugins over `provider`, guarded as `db` guards what it makes: its queries reach the database only as `provider` sends them. */
export const overProvider = (db: Db, provider: ConnectionProvider): Db => {
  const made = new BatchDb(db.getExecutor().withConnectionProvider(provider))
  const guard = (db as Guarding)[guardOf]
  return guard ? guard(made) : made
}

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
