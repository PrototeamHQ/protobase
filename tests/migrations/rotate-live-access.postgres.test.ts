import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { rotateLiveAccess } from '../../packages/cli/src/migration/rotate-live-access'
import { liveAccessSchemaSql } from '../../packages/server/src/schema-modules/feature-schemas-sql'
import { openPostgresDatabase, postgresTemplateReady, type PostgresDatabase } from '../../test-support/postgres-database'

// `migrate` gives the live tokens a new access id when the config code changed, revoking the one before in the changes
// service's table while it is there.
describe.skipIf(!(await postgresTemplateReady('empty')))("the live tokens' access id", () => {
  let pg: PostgresDatabase
  let sql: postgres.Sql

  beforeAll(async () => {
    pg = await openPostgresDatabase('empty')
    sql = postgres(pg.url, { max: 1, onnotice: () => {} })
  })

  afterAll(async () => {
    await sql?.end()
    await pg?.close()
  })

  const migrate = async (config: string | undefined) => {
    const printed: string[] = []
    await sql.begin((tx) => rotateLiveAccess(tx, config, (text) => printed.push(text)))
    return printed.join('')
  }
  const recorded = async () => (await sql<{ id: string; config: string }[]>`select id, config from relay.live_access`)[0]
  const revocations = () => sql<{ sid: string; exp: string }[]>`select sid, exp::text from changes.revocations order by sid`

  it('does nothing without its table, as for an app the relay does not serve', async () => {
    expect(await migrate('a')).toBe('')
    expect((await sql`select to_regclass('relay.live_access') as found`)[0]!.found).toBeNull()
  })

  it('records an id, and a new one for other config code, revoking the one before once the changes service is there', async () => {
    await pg.exec(liveAccessSchemaSql())
    expect(await migrate('a')).toBe('')
    const first = (await recorded())!
    expect(first.config).toBe('a')
    expect(await migrate('a')).toBe('')
    expect(await recorded()).toEqual(first)

    // Without changes.revocations no token was given, so there is nothing to revoke.
    expect(await migrate('b')).toBe('')
    const second = (await recorded())!
    expect(second).toEqual({ id: expect.not.stringMatching(first.id), config: 'b' })

    await pg.exec('create schema changes; create table changes.revocations (sid text not null, exp bigint not null)')
    await pg.exec("insert into changes.revocations values ('expired', 1)")
    const before = Math.ceil(Date.now() / 1000)
    expect(await migrate('c')).toBe('ended the live tokens given under the config before\n')
    const rows = await revocations()
    expect(rows.map((row) => row.sid)).toEqual([`access:${second.id}`])
    expect(Number(rows[0]!.exp) - before).toBeGreaterThanOrEqual(7200)
    expect(Number(rows[0]!.exp) - before).toBeLessThan(7210)

    // A bundle built without the config's hash counts as changed every time.
    const third = (await recorded())!
    expect(await migrate(undefined)).toBe('ended the live tokens given under the config before\n')
    expect(await recorded()).toEqual({ id: expect.not.stringMatching(third.id), config: '' })
  })
})
