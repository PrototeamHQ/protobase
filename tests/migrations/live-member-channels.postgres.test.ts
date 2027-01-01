import { sql } from 'kysely'
import postgres from 'postgres'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import { rotateLiveAccess } from '../../packages/cli/src/migration/rotate-live-access'
import { createAuth } from '../../packages/server/src/better-auth/create-auth'
import { createOrganization } from '../../packages/server/src/better-auth/organizations/host'
import { storeNames } from '../../packages/server/src/better-auth/store/store-names'
import { createUser } from '../../packages/server/src/better-auth/users'
import { jobsSchemaSql } from '../../packages/server/src/jobs/jobs-module'
import { relayModule } from '../../packages/server/src/relay/relay-module'
import type { RealtimeRelaySettings } from '../../packages/server/src/relay/relay-options'
import { relayInput } from '../../packages/server/src/relay/relay-targets'
import { liveAccessSchemaSql } from '../../packages/server/src/schema-modules/feature-schemas-sql'
import { moduleDifference } from '../../packages/server/src/schema-modules/module-difference'
import { openPostgresDatabase, postgresTemplateReady, type PostgresDatabase } from '../../test-support/postgres-database'

const rooms = resource('rooms').table('rooms').fields({ id: f.integer(), workspace: f.text(), readers: f.json().optional() }).primaryKey((r) => r.id).tenant((r) => r.workspace).live().toModel()
const halls = resource('halls').table('halls').fields({ id: f.integer(), readers: f.json().optional(), closed: f.timestamp().optional() }).primaryKey((r) => r.id).softDelete((r) => r.closed).live().toModel()
const teams = resource('teams').table('teams').fields({ id: f.integer(), workspace: f.text(), name: f.text(), closed: f.timestamp().optional() }).primaryKey((r) => r.id).tenant((r) => r.workspace).softDelete((r) => r.closed).live().toModel()
const roster = resource('roster').table('roster').fields({ id: f.integer(), team: f.relation('teams'), person: f.text() }).primaryKey((r) => r.id).live().toModel()
const tables = `create table rooms (id integer primary key, workspace text not null, readers jsonb);
  create table halls (id integer primary key, readers jsonb, closed timestamptz);
  create table teams (id integer primary key, workspace text not null, name text not null, closed timestamptz);
  create table roster (id integer primary key, team integer not null, person text not null);
  create index on roster (team);
  create schema changes; create table changes.revocations (sid text not null, exp bigint not null);`

// What the changes service reads to end a person's live tokens, for writes that leave the members' own rows as they are.
describe.skipIf(!(await postgresTemplateReady('auth')))('live access when a channel itself changes', () => {
  let pg: PostgresDatabase
  let migrations: postgres.Sql

  beforeEach(async () => {
    pg = await openPostgresDatabase('auth')
    migrations = postgres(pg.url, { max: 1, onnotice: () => {} })
  })
  afterEach(async () => {
    await migrations?.end()
    await pg?.close()
  })

  const authOf = (options: Pick<Parameters<typeof createAuth>[0], 'organizations' | 'people' | 'roles'>) =>
    createAuth({ database: { dialect: pg.dialect, type: 'postgres' }, baseURL: 'http://localhost:5173', secret: 'channels-test-secret-0123456789abcdef', mailer: false, ...options })
  const install = async (auth: ReturnType<typeof createAuth>, channels: RealtimeRelaySettings['channels']) => {
    await pg.exec(tables)
    await pg.exec(jobsSchemaSql())
    await pg.exec(moduleDifference(relayModule, relayInput(channels, [rooms, halls, teams, roster], storeNames(auth)), undefined).sql!)
    await pg.exec(liveAccessSchemaSql())
    await migrations.begin((tx) => rotateLiveAccess(tx, 'same', () => {}))
  }
  const ended = async () =>
    (await sql<{ person: string }>`delete from changes.revocations returning split_part(sid, ':', 4) as person`.execute(pg.db)).rows.map((row) => row.person).sort()

  it('ends for the people of a members resource once their channel moves or goes, and for writes of a role without rights on the auth store', async () => {
    const auth = authOf({ organizations: { default: { id: 'default', name: 'Default', slug: 'default' } } })
    await auth.$context
    const owner = String((await createUser(auth, { email: 'ana@example.com', name: 'ana', password: 'correct horse battery' })).id)
    await createOrganization(auth, { id: 'shop', name: 'Shop', slug: 'shop', owner: 'ana@example.com' })
    await install(auth, { rooms: { members: { field: 'readers', organization: 'when-null' } }, teams: { members: { resource: 'roster', channel: 'team', user: 'person' } } })
    await pg.exec(`insert into teams values (1, 'shop', 'One'), (2, 'shop', 'Two'), (3, 'shop', 'Three'), (4, 'shop', 'Four');
      insert into roster values (1, 1, 'ann'), (2, 1, 'bob'), (3, 2, 'cat'), (4, 3, 'dan'), (5, 4, 'eve');
      insert into rooms values (1, 'shop', null), (2, 'shop', '["gus", "hal"]');`)

    await pg.db.transaction().execute(async (trx) => {
      const scans = async () => (await sql`select seq_scan, idx_scan from pg_stat_xact_user_tables where relid = 'roster'::regclass`.execute(trx)).rows
      const before = await scans()
      await sql`update teams set name = 'Renamed'`.execute(trx)
      expect(await scans()).toEqual(before)
    })
    expect(await ended()).toEqual([])
    await sql`update teams set workspace = 'other' where id = 1`.execute(pg.db)
    expect(await ended()).toEqual(['ann', 'bob'])
    await sql`update teams set closed = now() where id = 2`.execute(pg.db)
    expect(await ended()).toEqual(['cat'])
    await sql`delete from teams where id = 3`.execute(pg.db)
    expect(await ended()).toEqual(['dan'])

    // The role writes the app's tables alone. A temporary table of its own stands in for no table the trigger reads.
    await pg.exec(`do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
      grant select, update, delete on rooms, teams, roster to authenticated;
      grant usage on schema realtime to authenticated; grant select, insert, delete on realtime.members to authenticated;`)
    await pg.db.transaction().execute(async (trx) => {
      await sql`set local role authenticated`.execute(trx)
      await sql`create temporary table member (organization_id text, user_id text)`.execute(trx)
      await sql`create temporary table token_revision (id text, rev int, live_rev bigint)`.execute(trx)
      await sql`update rooms set readers = '["gus"]' where id = 2`.execute(trx)
      await sql`update rooms set readers = '[]' where id = 1`.execute(trx)
      await sql`delete from roster where id = 5`.execute(trx)
    })
    expect(await ended()).toEqual(['eve', 'hal', owner].sort())
    await expect(pg.db.transaction().execute(async (trx) => {
      await sql`set local role authenticated`.execute(trx)
      await sql`select from changes.revocations`.execute(trx)
    })).rejects.toThrow('permission denied')
  })

  it("ends for everyone signed in once an app-wide channel turns private or goes, with organizations off", async () => {
    const auth = authOf({ roles: { staff: 'Staff' }, people: ['staff'] })
    await auth.$context
    const ids: string[] = []
    for (const name of ['ana', 'ben', 'cat']) ids.push(String((await createUser(auth, { email: `${name}@example.com`, name, password: 'correct horse battery', role: 'staff' })).id))
    const [ana, ben] = ids
    await install(auth, { halls: { members: { field: 'readers', organization: 'when-null' } } })
    // Cat's session is over, so no live token of theirs is left to end.
    await sql`insert into session (id, token, user_id, expires_at, created_at, updated_at) values ('s1', 't1', ${ana}, now() + interval '1 day', now(), now()),
      ('s2', 't2', ${ben}, now() + interval '1 day', now(), now()), ('s3', 't3', ${ids[2]}, now() - interval '1 day', now(), now())`.execute(pg.db)
    await sql`insert into halls values (1, null), (2, null), (3, null)`.execute(pg.db)
    expect(await ended()).toEqual([])
    await sql`update halls set readers = ${JSON.stringify([ana])}::jsonb where id = 1`.execute(pg.db)
    expect(await ended()).toEqual([ben])
    await sql`update halls set closed = now() where id = 2`.execute(pg.db)
    expect(await ended()).toEqual([ana, ben].sort())
    await sql`delete from halls where id = 1`.execute(pg.db)
    expect(await ended()).toEqual([ana])
    await sql`truncate halls`.execute(pg.db)
    expect(await ended()).toEqual([ana, ben].sort())
  })
})
