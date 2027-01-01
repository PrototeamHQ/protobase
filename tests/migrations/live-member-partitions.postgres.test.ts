import { sql } from 'kysely'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import { rotateLiveAccess } from '../../packages/cli/src/migration/rotate-live-access'
import { createAuth } from '../../packages/server/src/better-auth/create-auth'
import { storeNames } from '../../packages/server/src/better-auth/store/store-names'
import { jobsSchemaSql } from '../../packages/server/src/jobs/jobs-module'
import { readLiveMembers } from '../../packages/server/src/relay/member-revocations-sql'
import { relayModule } from '../../packages/server/src/relay/relay-module'
import { relayInput } from '../../packages/server/src/relay/relay-targets'
import { liveAccessSchemaSql } from '../../packages/server/src/schema-modules/feature-schemas-sql'
import { moduleDifference } from '../../packages/server/src/schema-modules/module-difference'
import { openPostgresDatabase, postgresTemplateReady, type PostgresDatabase } from '../../test-support/postgres-database'

// A statement that names a partition fires only that partition's triggers, so each one ends its own people's tokens.
describe.skipIf(!(await postgresTemplateReady('auth')))('live access of people on partitioned channel records', () => {
  let pg: PostgresDatabase
  let migrations: postgres.Sql

  beforeAll(async () => {
    pg = await openPostgresDatabase('auth')
    migrations = postgres(pg.url, { max: 1, onnotice: () => {} })
  })
  afterAll(async () => {
    await migrations?.end()
    await pg?.close()
  })

  const migrate = () => migrations.begin((tx) => rotateLiveAccess(tx, 'same', () => {}))
  // The people whose access ended since the last look, once for each revocation.
  const ended = async () =>
    (await sql<{ person: string }>`delete from changes.revocations returning split_part(sid, ':', 4) as person`.execute(pg.db)).rows.map((row) => row.person).sort()

  it('ends with a write that names a partition, one attached later included, while people on its siblings keep theirs', async () => {
    const auth = createAuth({ database: { dialect: pg.dialect, type: 'postgres' }, baseURL: 'http://localhost:5173', secret: 'partition-test-secret-0123456789abcdef', mailer: false })
    const rooms = resource('rooms').table('rooms').fields({ id: f.integer(), readers: f.json() }).primaryKey((r) => r.id).live().toModel()
    const input = relayInput({ rooms: { members: { field: 'readers' } } }, [rooms], storeNames(auth))
    await pg.exec(`create table rooms (id integer primary key, readers jsonb not null) partition by range (id);
      create table rooms_low partition of rooms for values from (0) to (10);
      create table rooms_high partition of rooms for values from (10) to (20) partition by range (id);
      create table rooms_high_all partition of rooms_high for values from (10) to (20);
      create schema changes; create table changes.revocations (sid text not null, exp bigint not null);`)
    await pg.exec(jobsSchemaSql())
    await pg.exec(moduleDifference(relayModule, input, undefined).sql!)
    await pg.exec(liveAccessSchemaSql())
    await migrate()
    await sql`insert into rooms values (1, '["ann", "bob"]'), (2, '["cat"]'), (10, '["dan", "eve"]'), (11, '["fay"]')`.execute(pg.db)
    expect(await ended()).toEqual([])

    await sql`update rooms_low set readers = '["ann"]' where id = 1`.execute(pg.db)
    expect(await ended()).toEqual(['bob'])
    await sql`update rooms_high_all set readers = '["dan"]' where id = 10`.execute(pg.db)
    expect(await ended()).toEqual(['eve'])
    await sql`delete from rooms_high where id = 11`.execute(pg.db)
    expect(await ended()).toEqual(['fay'])
    await sql`delete from rooms where id = 2`.execute(pg.db)
    expect(await ended()).toEqual(['cat'])
    await sql`truncate rooms_low`.execute(pg.db)
    expect(await ended()).toEqual(['ann'])

    // The next migrate covers it, though the config is the same.
    await pg.exec(`create table rooms_next (id integer primary key, readers jsonb not null);
      alter table rooms attach partition rooms_next for values from (20) to (30);`)
    expect((await readLiveMembers(pg.db, input))!.sessions.digest).toBe('')
    await migrate()
    expect((await readLiveMembers(pg.db, input))!.sessions.digest).not.toBe('')
    await sql`insert into rooms_next values (20, '["gus", "hal"]')`.execute(pg.db)
    await sql`update rooms_next set readers = '["gus"]'`.execute(pg.db)
    expect(await ended()).toEqual(['hal'])
    await sql`truncate rooms_next`.execute(pg.db)
    expect(await ended()).toEqual(['gus'])

    // Attached and covered in one transaction, a removal waiting to write to the partition fires its triggers.
    await pg.exec(`create table rooms_last (id integer primary key, readers jsonb not null); insert into rooms_last values (30, '["ida", "jon"]')`)
    let removal: Promise<unknown> | undefined
    await migrations.begin(async (tx) => {
      await tx.unsafe('alter table rooms attach partition rooms_last for values from (30) to (40)')
      removal = sql`update rooms_last set readers = '["ida"]'`.execute(pg.db)
      await expect.poll(async () => (await tx`select count(*)::int as waiting from pg_locks where relation = 'rooms_last'::regclass and not granted`)[0]!.waiting).toBe(1)
      await tx.unsafe('select relay.cover_live_member_partitions()')
    })
    await removal
    expect(await ended()).toEqual(['jon'])
    await sql`truncate rooms`.execute(pg.db)
    expect(new Set(await ended())).toEqual(new Set(['dan', 'ida']))
  })
})
