import { f, resource } from '@protobase/schema'
import { Kysely, PostgresDialect, sql } from 'kysely'
import { describe, expect, it } from 'vitest'
import { resolveNames } from '../../packages/server/src/better-auth/names/resolve-names'
import { activeAccountIds, appPeople } from '../../packages/server/src/better-auth/organizations/app-people'
import { keptNames, pinnedOrganization } from '../../packages/server/src/better-auth/organizations/kept-organizations'
import { clearPeoplePresence, observePeoplePresence } from '../../packages/server/src/relay/app-presence'
import { presenceUpsert } from '../../packages/server/src/relay/presence-sql'
import { openPostgresDatabase, postgresTemplateReady } from '../../test-support/postgres-database'

describe.skipIf(!(await postgresTemplateReady('empty')))('people audience in Postgres', () => {
  it('uses the configured auth schema, roles, ban and pin for bounded search and lookups', async () => {
    const database = await openPostgresDatabase('empty')
    await database.exec(`
      create schema accounts;
      create table accounts.people (
        id text primary key, label text, image text, email text, grant_names text, blocked boolean, blocked_until timestamptz
      );
      create table accounts.organization (id text primary key);
      create table accounts.members (organization_id text, user_id text, primary key (organization_id, user_id));
      insert into accounts.people (id, label, grant_names, blocked, blocked_until) values
        ('a', 'Abby de Vries', 'reader', false, null),
        ('b', 'Aaron Bee', '{reader}', true, '2000-01-01'),
        ('c', 'Cora', 'reader', true, null),
        ('d', 'Dara', 'unassigned', false, null),
        ('e', 'Eve', 'unconfigured', false, null),
        ('f', 'Finn', null, false, null);
    `)
    const names = resolveNames({ schema: 'accounts', modules: ['auth'], tables: {
      user: { name: 'people', columns: { name: 'label', role: 'grant_names', banned: 'blocked', ban_expires: 'blocked_until' } },
      member: { name: 'members' },
    } })
    const kept = keptNames(names)
    const pin = { id: 'kept', name: 'Kept', slug: 'kept' }
    const options = { names, kept, db: () => database.db, pinned: () => pinnedOrganization(database.db, kept, { default: pin, tenant: pin.id }) }
    const people = appPeople({ ...options, roles: ['reader'] })
    const pinnedOnly = appPeople(options)
    expect(await pinnedOnly.available()).toBe(false)
    expect(await pinnedOnly.eligible(['a', 'b', 'd'])).toEqual([])

    expect(await people.eligible(['a', 'b', 'c', 'd', 'e', 'f', 'missing'])).toEqual(['a', 'b'])
    expect((await people.list({ after: 'a', limit: 1 })).map(({ id }) => id)).toEqual(['b'])
    expect((await people.list({ q: 'aB' }, 'a')).map(({ id }) => id)).toEqual(['a'])
    expect((await people.list({ q: 'vries  abby' }, 'a')).map(({ id }) => id)).toEqual(['a'])
    expect(await people.list({ q: '%' }, 'a')).toEqual([])
    expect((await people.searchNames('', 1)).map(({ id }) => id)).toEqual(['b'])
    expect(await people.list({}, 'd')).toEqual([])

    await database.exec(`
      insert into accounts.organization values ('kept'), ('other');
      insert into accounts.members values ('other', 'a'), ('kept', 'b'), ('kept', 'c'), ('kept', 'd');
    `)
    expect((await activeAccountIds(options)(['a', 'b', 'c', 'd', 'e', 'f', 'missing'])).sort()).toEqual(['a', 'b', 'd', 'e', 'f'])
    expect(await people.scope()).toBe('kept')
    expect(await pinnedOnly.available()).toBe(true)
    expect((await pinnedOnly.eligible(['a', 'b', 'c', 'd'])).sort()).toEqual(['b', 'd'])
    expect(await people.eligible(['a', 'b', 'c', 'd'])).toEqual(['b', 'd'])
    expect(await people.list({}, 'a')).toEqual([])
    expect((await people.list({ ids: ['b', 'd', 'a'] }, 'b')).map(({ id }) => id)).toEqual(['b', 'd'])

    const single = new Kysely({ dialect: new PostgresDialect({ pool: database.pool({ max: 1, connectionTimeoutMillis: 1000 }) }) })
    const fromStore = appPeople({
      names, kept, db: () => single,
      pinned: (db) => pinnedOrganization(db, kept, { default: pin, tenant: pin.id }),
    })
    await single.transaction().execute(async (trx) => {
      await sql`update accounts.people set label = 'Dara in this transaction' where id = 'd'`.execute(trx)
      expect(await fromStore.list({ ids: ['d'] }, 'b', trx)).toEqual([{ id: 'd', name: 'Dara in this transaction', image: null }])
    })
    const separate = await openPostgresDatabase('empty')
    await separate.db.transaction().execute(async (trx) => {
      expect((await fromStore.list({ ids: ['d'] }, 'b', trx)).map(({ name }) => name)).toEqual(['Dara in this transaction'])
    })
  })

  it('clears only a departing member’s unchanged presence report', async () => {
    const database = await openPostgresDatabase('empty')
    await database.exec(`
      create table presences (user_id text primary key, status text not null, since timestamptz not null);
      insert into presences values ('returned', 'online', '2020-01-01'), ('left', 'online', '2020-01-01');
    `)
    const model = resource('presences').table('presences')
      .fields({ user_id: f.text(), status: f.text(), since: f.timestamp() }).primaryKey((r) => r.user_id).live().toModel()
    const presence = { model, user: 'user_id', status: 'status', at: 'since' }
    const removed = ['returned', 'left']
    const observed = await observePeoplePresence(database.db, presence, removed)
    // The later report differs at sub-millisecond precision, which a JavaScript Date would lose.
    await database.exec("update presences set since = since + interval '1 microsecond' where user_id = 'returned'")
    const events = await clearPeoplePresence(database.db, presence, { removed, observed, channel: 'people/app' }, 'test')
    expect(events).toMatchObject([{ channel: 'people/app', payload: { user: 'left', status: 'offline', at: '2020-01-01T00:00:00.000001Z' } }])
    const { rows } = await sql`select user_id, status from presences order by user_id`.execute(database.db)
    expect(rows).toEqual([{ user_id: 'left', status: 'offline' }, { user_id: 'returned', status: 'online' }])

    const at = Date.parse('2020-01-01T00:00:00.000Z')
    const statusOfLeft = async () => (await sql<{ status: string }>`select status from presences where user_id = 'left'`.execute(database.db)).rows[0]?.status
    await presenceUpsert(presence, [{ user: 'left', status: 'online', at }]).execute(database.db)
    expect(await statusOfLeft()).toBe('offline')
    await presenceUpsert(presence, [{ user: 'left', status: 'online', at: at + 1 }]).execute(database.db)
    expect(await statusOfLeft()).toBe('online')
  })
})
