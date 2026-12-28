import { f, resource } from '@protobase/schema'
import { Kysely, PostgresDialect, sql } from 'kysely'
import { describe, expect, it, vi } from 'vitest'
import { resolveNames } from '../../packages/server/src/better-auth/names/resolve-names'
import { activeAccountIds, appPeople } from '../../packages/server/src/better-auth/organizations/app-people'
import { keptNames, pinnedOrganization } from '../../packages/server/src/better-auth/organizations/kept-organizations'
import { clearPeoplePresence, observePeoplePresence } from '../../packages/server/src/relay/app-presence'
import { appRelayAudience } from '../../packages/server/src/relay/app-audience'
import { appPeopleSql } from '../../packages/server/src/relay/app-people-sql'
import { appFormerChannels } from '../../packages/server/src/relay/organization-channels-sql'
import { presenceUpsert } from '../../packages/server/src/relay/presence-sql'
import { relayModels } from '../../packages/server/src/relay/relay-models'
import { change } from '../../packages/server/src/relay/testing/chat-models'
import { openPostgresDatabase, postgresTemplateReady } from '../../test-support/postgres-database'

describe.skipIf(!(await postgresTemplateReady('empty')))('people audience in Postgres', () => {
  it('queues retained sessions on activation and both user IDs when a watched row moves', async () => {
    const database = await openPostgresDatabase('jobs')
    await database.exec(`
      create schema relay;
      create table accounts (id text primary key);
      create table grants (id text primary key references accounts, role text);
      create table sign_ins (id text primary key, subject text references accounts);
      insert into accounts values ('first'), ('second'), ('third');
      insert into grants values ('first', 'reader');
      insert into sign_ins values ('one', 'first'), ('two', 'first'), ('three', 'third');
    `)
    await database.exec(appPeopleSql({
      accounts: 'accounts', sources: [{ table: 'grants', columns: ['role'] }],
      sessions: { table: 'sign_ins', user: 'subject' },
    }).join(';\n'))
    const payloads = async () => (await sql<{ data: unknown }>`select data from jobs.job where name = 'relay.people-send' order by id`.execute(database.db)).rows.map(({ data }) => data)
    expect(await payloads()).toEqual([{ people: ['first', 'third'] }])
    await database.exec("update grants set id = 'second' where id = 'first'")
    expect(await payloads()).toEqual([{ people: ['first', 'third'] }, { people: ['first', 'second'] }])
    expect((await sql`select id, subject from sign_ins order by id`.execute(database.db)).rows).toEqual([
      { id: 'one', subject: 'first' }, { id: 'three', subject: 'third' }, { id: 'two', subject: 'first' },
    ])
  })

  it('pages former channels by their integer key even when the column is named channel', async () => {
    const database = await openPostgresDatabase('empty')
    await database.exec('create table rooms (channel integer primary key); insert into rooms values (1), (2), (10), (11)')
    const model = resource('rooms').table('rooms').fields({ channel: f.integer() }).primaryKey((r) => r.channel).toModel()
    const listed = { model, field: 'member_ids', audience: true as const }
    const first = (await appFormerChannels(listed, undefined, undefined, 2).execute(database.db)).rows
    expect(first).toEqual([{ channel: '1' }, { channel: '2' }])
    expect((await appFormerChannels(listed, undefined, first.at(-1)!.channel, 2).execute(database.db)).rows).toEqual([{ channel: '10' }, { channel: '11' }])
  })

  it('reconciles members-table grants when the channel enters or leaves the configured tenant', async () => {
    const database = await openPostgresDatabase('empty')
    await database.exec(`
      create table rooms (id integer primary key, owner text not null);
      create table members (id integer primary key, room_id integer references rooms, name text);
      create index on members (room_id);
      insert into rooms values (1, 'outside');
      insert into members values (1, 1, 'kept'), (2, 1, 'withdrawn'), (3, 1, 'kept');
    `)
    const rooms = resource('rooms').table('rooms').fields({ id: f.integer(), owner: f.text() }).primaryKey((r) => r.id).tenant((r) => r.owner).live().toModel()
    const members = resource('members').table('members').fields({ id: f.integer(), room_id: f.relation('rooms'), name: f.text() }).primaryKey((r) => r.id).live().toModel()
    const models = relayModels({ channels: { rooms: { members: { resource: 'members', channel: 'room_id', user: 'name' } } } }, [rooms, members], true)
    const audience = appRelayAudience({ scope: async () => 'inside', available: async () => true, has: async () => true, list: async () => [], sessionUsers: async () => [], eligible: async () => ['kept'] }, models, 'chat', database.db)
    const queue = vi.fn(async () => {})
    const inside = { id: 1, owner: 'inside' }
    const outside = { id: 1, owner: 'outside' }
    await audience.moveChannel(database.db, change('rooms', 'update', { before: inside, after: outside }), queue)
    await database.exec("update rooms set owner = 'inside'")
    await audience.moveChannel(database.db, change('rooms', 'update', { before: outside, after: inside }), queue)
    expect(queue).toHaveBeenNthCalledWith(1, database.db, [{ kind: 'remove', channel: 'rooms/1', users: ['kept', 'withdrawn'] }])
    expect(queue).toHaveBeenNthCalledWith(2, database.db, [
      { kind: 'add', channel: 'rooms/1', users: ['kept'] },
      expect.objectContaining({ event: 'joined', payload: { channel: 'rooms/1' } }),
    ])
  })

  it('uses the configured auth schema, roles, ban and pin for bounded search and lookups', async () => {
    const database = await openPostgresDatabase('empty')
    await database.exec(`
      create schema accounts;
      create table accounts.people (
        id text primary key, label text, image text, email text, grant_names text, blocked boolean, blocked_until timestamptz
      );
      create table accounts.organization (id text primary key);
      create table accounts.members (organization_id text, user_id text, primary key (organization_id, user_id));
      create table accounts.sign_ins (id text primary key, subject text not null);
      create index on accounts.sign_ins (subject);
      insert into accounts.sign_ins values ('first', 'a'), ('second', 'a'), ('third', 'c');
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
      session: { name: 'sign_ins', columns: { user_id: 'subject' } },
    } })
    const kept = keptNames(names)
    const pin = { id: 'kept', name: 'Kept', slug: 'kept' }
    const options = { names, kept, db: () => database.db, pinned: () => pinnedOrganization(database.db, kept, { default: pin, tenant: pin.id }) }
    const people = appPeople({ ...options, roles: ['reader'] })
    const pinnedOnly = appPeople(options)
    expect(await pinnedOnly.available()).toBe(false)
    expect(await pinnedOnly.eligible(['a', 'b', 'd'])).toEqual([])

    expect(await people.eligible(['a', 'b', 'c', 'd', 'e', 'f', 'missing'])).toEqual(['a', 'b'])
    expect(await people.sessionUsers(undefined, 1)).toEqual(['a'])
    expect(await people.sessionUsers('a', 1)).toEqual(['c'])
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
