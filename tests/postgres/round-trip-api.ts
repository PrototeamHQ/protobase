import { Kysely, sql } from 'kysely'
import pg from 'pg'
import { createAdmin } from '@protobase/server'
import { appDialect, appPool } from '@protobase/server/internal'
import { databaseUrl } from '../../scripts/test-db/templates'
import { openPostgresDatabase } from '../../test-support/postgres-database'
import { openRoundTripProxy } from '../../test-support/round-trip-proxy'
import { signTestToken, testAuthenticator } from '../../test-support/server'

/**
 * The API over `resources` on a fresh database that `schema` sets up, reached at `server` through a proxy that counts
 * round trips (`proxy.trips()`, from after the app started); `other` runs a statement as another writer, straight to the
 * server, and `client` opens such a connection to hold. What it opens goes to `opened`, to close after the test.
 */
export const openRoundTripApi = async (server: string, resources: Parameters<typeof createAdmin>[0]['resources'], schema: string, opened: (() => Promise<void>)[]) => {
  const database = await openPostgresDatabase('empty')
  opened.push(database.close)
  await database.exec(schema)
  const proxy = await openRoundTripProxy(databaseUrl(new URL(database.url).pathname.slice(1), server))
  opened.push(proxy.close)
  const db = new Kysely<any>({ dialect: appDialect(appPool(pg, proxy.url, 1)) })
  opened.push(() => db.destroy())
  const app = await createAdmin({ resources, db, authenticate: testAuthenticator })
  await sql`select 1`.execute(db)
  const call = (path: string, init: { method: string; headers?: Record<string, string>; body?: unknown }) =>
    app.request(`/api/v1/${path}`, {
      method: init.method,
      headers: { authorization: `Bearer ${signTestToken({ roles: ['admin'] })}`, 'content-type': 'application/json', ...init.headers },
      ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
    })
  const client = async () => {
    const connection = new pg.Client({ connectionString: database.url })
    await connection.connect()
    opened.push(() => connection.end())
    return connection
  }
  const other = async (statement: string) => {
    const connection = new pg.Client({ connectionString: database.url })
    await connection.connect()
    try {
      await connection.query(statement)
    } finally {
      await connection.end()
    }
  }
  return { call, proxy, other, client }
}
