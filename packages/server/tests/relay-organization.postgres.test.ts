import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { f, resource } from '@protobase/schema'
import { changeCommands } from '../src/relay/change-commands'
import { maxCommandUsers } from '../src/relay/command-users'
import { departuresAt, departuresOf, pruneDepartures, settleDepartures } from '../src/relay/departures-sql'
import { memberships } from '../src/relay/members-sql'
import { organizationAudience, organizationMemberships, presenceOrganizations } from '../src/relay/organization-audience'
import { membersPerSend, memberTableSql, relaySendGroup, relaySendJob } from '../src/relay/organization-members-sql'
import { organizationTransfers } from '../src/relay/organization-transfers'
import { organizationMoves, type MemberPair } from '../src/relay/organization-moves'
import { organizationCommands } from '../src/relay/organization-grants'
import { departedChannels } from '../src/relay/organization-channels-sql'
import type { OrganizationMembers } from '../src/relay/organization-members'
import { listedTable, listedTableSql, membersFunctionsSql, membersTableSql } from '../src/relay/realtime-members-sql'
import { presenceCommands } from '../src/relay/presence-commands'
import { relayJobs } from '../src/relay/relay-jobs'
import type { RelayCommand } from '../src/relay/relay-commands'
import { relayModels } from '../src/relay/relay-models'
import { relayModule } from '../src/relay/relay-module'
import { resourceEntry } from '../src/schema-modules/resource-difference'
import { chatModels, chatPresence, change, workspaceChannelsModel } from '../src/relay/testing/chat-models'
import { openPostgresDatabase, postgresTemplateReady, type PostgresDatabase } from '../../../test-support/postgres-database'

// A workspace chat's channels on real Postgres: a public channel, whose `member_ids` is null, reaches every member of
// its organization through the auth store's member table; a private one only the people it lists, through
// `realtime.members`; a change of who is in an organization queues the jobs that move them in or out of its public
// channels and its people channel, from the member table's triggers; and presence reaches an organization through its
// people channel, however many members it has.
const ready = await postgresTemplateReady('jobs')

const models = relayModels({ channels: { channels: { members: { field: 'member_ids', organization: 'when-null' } } } }, [workspaceChannelsModel()])
const store: OrganizationMembers = { table: 'auth.member', organization: 'organization_id', user: 'user_id' }

const tables = `
create schema auth;
create table auth.member (id text primary key, organization_id text not null, user_id text not null, role text not null);
create index on auth.member (organization_id);
create index on auth.member (user_id);
insert into auth.member values ('m1', 'a', 'ann', 'owner'), ('m2', 'a', 'bob', 'member'), ('m3', 'b', 'carl', 'owner');
create table channels (id integer primary key, organization_id text not null, member_ids jsonb, deleted_at timestamptz);
create index channels_public on channels (organization_id) where member_ids is null and deleted_at is null;
insert into channels values (1, 'a', null, null), (2, 'a', '["ann"]', null), (3, 'a', '[]', null), (4, 'b', null, null), (5, 'a', null, '2026-11-01');
create schema changes;
create table changes.outbox (id bigint primary key);
`

const statements = (list: readonly string[]) => `${list.join(';\n')};`

// Every command of a move, its people sorted, by kind and channel.
const sortedMoves = (commands: readonly { kind: string; channel: string; users?: string[] }[]) =>
  commands
    .map((command) => (command.users ? { ...command, users: [...command.users].sort() } : command))
    .sort((a, b) => `${a.kind}:${a.channel}`.localeCompare(`${b.kind}:${b.channel}`))

let pg: PostgresDatabase
beforeAll(async () => {
  if (!ready) return
  pg = await openPostgresDatabase('jobs')
  await pg.exec(tables)
  await pg.exec(statements([...membersTableSql, ...membersFunctionsSql, ...listedTableSql(listedTable(models.channels.get('channels')!.listed!)), ...memberTableSql({ table: '"auth"."member"', organization: 'organization_id', user: 'user_id' })]))
})
afterAll(async () => {
  await pg?.close()
})

// The pairs the member table's triggers queued since the last read, each job taken off the queue as it is read: sends
// in the relay's ordered group, so each goes before the notices queued after it.
const queued = async (): Promise<MemberPair[]> => {
  const { rows } = await sql<{ data: { members: MemberPair[] }; group: string }>`delete from jobs.job where name = ${relaySendJob} returning data, singleton_key as group`.execute(pg.db)
  expect(rows.every((row) => row.group === relaySendGroup)).toBe(true)
  return rows.flatMap((row) => row.data.members)
}

describe.skipIf(!ready)('channels that reach their whole organization', () => {
  it('list a public channel in the tickets of its organization alone, beside the private ones a person is listed in', async () => {
    const ticket = async (user: string) => [...(await memberships(pg.db, models, user, store)), ...(await organizationMemberships(pg.db, models, store, user))].sort()
    expect(await ticket('ann')).toEqual(['channels/1', 'channels/2', 'people/a'])
    expect(await ticket('bob')).toEqual(['channels/1', 'people/a'])
    expect(await ticket('carl')).toEqual(['channels/4', 'people/b'])
    expect(await ticket('nobody')).toEqual([])
  })

  it("read the members of the organizations a batch's records reach before or after their change", async () => {
    const closed = { resource: 'channels', key: '1', operation: 'update', before: { id: 1, organization_id: 'a', member_ids: null }, after: { id: 1, organization_id: 'a', member_ids: ['ann'] } } as never
    const reached = await organizationAudience(pg.db, models, store, [closed])
    expect(Object.fromEntries([...reached].map(([organization, people]) => [organization, people.sort()]))).toEqual({ a: ['ann', 'bob'] })
  })

  it('publish presence to the people channel of each organization a public channel reaches', async () => {
    const heard = await presenceOrganizations(pg.db, models, store, ['bob', 'carl', 'nobody'])
    expect(Object.fromEntries(heard)).toEqual({ bob: ['a'], carl: ['b'] })
  })

  it("move someone who joins an organization into its public channels, and someone who leaves it out, a new role moving nobody", async () => {
    await queued()
    await sql`insert into auth.member values ('m4', 'a', 'dora', 'member')`.execute(pg.db)
    const joined = await queued()
    expect(joined).toEqual([{ organization: 'a', user: 'dora' }])
    expect(await organizationMoves(pg.db, models, store, joined, 'job-1')).toEqual([
      { kind: 'add', channel: 'people/a', users: ['dora'] },
      { kind: 'publish', id: 'job-1:people/a:joined', channel: 'people', users: ['dora'], event: 'joined', payload: { channel: 'people/a' } },
      { kind: 'add', channel: 'channels/1', users: ['dora'] },
      { kind: 'publish', id: 'job-1:channels/1:joined', channel: 'people', users: ['dora'], event: 'joined', payload: { channel: 'channels/1' } },
    ])
    await sql`update auth.member set role = 'admin' where id = 'm4'`.execute(pg.db)
    expect(await queued()).toEqual([])
    await sql`delete from auth.member where id = 'm2'`.execute(pg.db)
    const left = await queued()
    expect(left).toEqual([{ organization: 'a', user: 'bob' }])
    // Out of its people channel and every channel of the organization's records, the soft-deleted one too.
    expect(sortedMoves(await organizationMoves(pg.db, models, store, left, 'job-2'))).toEqual(['channels/1', 'channels/2', 'channels/3', 'channels/5', 'people/a'].map((channel) => ({ kind: 'remove', channel, users: ['bob'] })))
    const touched = { resource: 'channels', key: '1', operation: 'update', before: { id: 1, organization_id: 'a', member_ids: null }, after: { id: 1, organization_id: 'a', member_ids: null } } as never
    // An unchanged audience takes no lookup. A membership change still reads the current organization.
    expect(await organizationAudience(pg.db, models, store, [touched])).toEqual(new Map())
    const closed = change('channels', 'update', { before: { id: 1, organization_id: 'a', member_ids: null }, after: { id: 1, organization_id: 'a', member_ids: [] } })
    expect((await organizationAudience(pg.db, models, store, [closed])).get('a')?.sort()).toEqual(['ann', 'dora'])
  })

  it("move someone a statement moves to another organization out of the old one's public channels and into the new one's", async () => {
    await sql`delete from auth.member where id = 'm4'`.execute(pg.db)
    await sql`insert into auth.member values ('m4', 'a', 'dora', 'member')`.execute(pg.db)
    await queued()
    await sql`update auth.member set organization_id = 'b' where id = 'm4'`.execute(pg.db)
    const moved = await queued()
    expect(moved.map((pair) => `${pair.organization}:${pair.user}`).sort()).toEqual(['a:dora', 'b:dora'])
    expect(sortedMoves(await organizationMoves(pg.db, models, store, moved, 'job-3'))).toEqual([
      { kind: 'add', channel: 'channels/4', users: ['dora'] },
      { kind: 'add', channel: 'people/b', users: ['dora'] },
      { kind: 'publish', id: 'job-3:people/b:joined', channel: 'people', users: ['dora'], event: 'joined', payload: { channel: 'people/b' } },
      { kind: 'publish', id: 'job-3:channels/4:joined', channel: 'people', users: ['dora'], event: 'joined', payload: { channel: 'channels/4' } },
      ...['channels/1', 'channels/2', 'channels/3', 'channels/5', 'people/a'].map((channel) => ({ kind: 'remove', channel, users: ['dora'] })),
    ])
  })

  it('move someone who left out of both a formerly public channel and a private one still listing them', async () => {
    await sql`insert into auth.member values ('m5', 'a', 'eve', 'member')`.execute(pg.db)
    await queued()
    await sql`delete from auth.member where id = 'm5'`.execute(pg.db)
    const left = await queued()
    // Before the move runs, the public channel turns private with nobody listed: its own change read the members
    // without eve, so only her move takes her out of it. The explicit list cannot override her departure.
    await sql`update channels set member_ids = '[]' where id = 1`.execute(pg.db)
    await sql`update channels set member_ids = '["ann", "eve"]' where id = 2`.execute(pg.db)
    const commands = sortedMoves(await organizationMoves(pg.db, models, store, left, 'job-4'))
    expect(commands).toContainEqual({ kind: 'remove', channel: 'channels/1', users: ['eve'] })
    expect.soft(commands).toContainEqual({ kind: 'remove', channel: 'channels/2', users: ['eve'] })
    const named = change('channels', 'update', { before: { id: 2, organization_id: 'a', member_ids: ['ann'] }, after: { id: 2, organization_id: 'a', member_ids: ['ann', 'eve'] } })
    const reached = await organizationAudience(pg.db, models, store, [named])
    expect.soft((await organizationCommands(pg.db, models, store, changeCommands(models, [named], new Set(), reached))).filter((command) => command.kind === 'add')).toEqual([])
    expect.soft(await memberships(pg.db, models, 'eve', store)).toEqual([])
    await sql`update channels set member_ids = null where id = 1`.execute(pg.db)
    await sql`update channels set member_ids = '["ann"]' where id = 2`.execute(pg.db)
  })

  it('take someone who left out of the private channels that list them alone, however many others the organization has', async () => {
    const directs = resource('directs').table('directs').fields({ id: f.integer(), organization_id: f.text(), member_ids: f.json() }).primaryKey((r) => r.id).tenant((r) => r.organization_id).live().toModel()
    const squads = resource('squads').table('squads').fields({ id: f.integer(), organization_id: f.text() }).primaryKey((r) => r.id).tenant((r) => r.organization_id).live().toModel()
    const places = resource('places').table('places').fields({ id: f.integer(), squad_id: f.relation('squads'), user_id: f.text() }).primaryKey((r) => r.id).live().toModel()
    const all = relayModels({ channels: { channels: { members: { field: 'member_ids', organization: 'when-null' } }, directs: { members: { field: 'member_ids' } }, squads: { members: { resource: 'places', channel: 'squad_id', user: 'user_id' } } } }, [workspaceChannelsModel(), directs, squads, places])
    await pg.exec(`create table directs (id integer primary key, organization_id text not null, member_ids jsonb not null);
      create table squads (id integer primary key, organization_id text not null);
      create table places (id integer primary key, squad_id integer not null, user_id text not null);`)
    await pg.exec(statements(listedTableSql(listedTable(all.channels.get('directs')!.listed!))))
    // Direct message 3 and squad 3 are in an organization ivy stays in.
    await pg.exec(`insert into directs select i, 'a', '["ann", "bob"]' from generate_series(10, 500) i;
      insert into directs values (1, 'a', '["ann", "ivy"]'), (3, 'b', '["carl", "ivy"]');
      insert into squads select i, 'a' from generate_series(10, 500) i;
      insert into squads values (1, 'a'), (3, 'b'); insert into places values (1, 1, 'ivy'), (2, 1, 'ann'), (3, 3, 'ivy');
      insert into auth.member values ('m7', 'b', 'ivy', 'member');`)
    await queued()
    const left = [{ organization: 'a', user: 'ivy' }]
    expect(sortedMoves(await organizationMoves(pg.db, all, store, left, 'job-7'))).toEqual(['channels/1', 'channels/2', 'channels/3', 'channels/5', 'directs/1', 'people/a', 'squads/1'].map((channel) => ({ kind: 'remove', channel, users: ['ivy'] })))
    await sql`delete from auth.member where id = 'm7'`.execute(pg.db)
    await queued()
  })

  it('take someone who left out of a public channel moved to another organization while their removal was refused, and forget them once no dispatch needs them', async () => {
    // The earlier moves above never settled theirs.
    await sql`delete from relay.departures`.execute(pg.db)
    await sql`insert into auth.member values ('m6', 'a', 'fay', 'member')`.execute(pg.db)
    await queued()
    await sql`delete from auth.member where id = 'm6'`.execute(pg.db)
    const left = await queued()
    const read = await departuresAt(pg.db, left)
    expect(await departuresOf(pg.db, ['a'])).toEqual(new Map([['a', ['fay']]]))
    // The relay refused her move's removal; before it is tried again, public channel 1 moves to organization b, so her
    // move no longer finds it, and its own change reads a's members without her.
    await sql`update channels set organization_id = 'b' where id = 1`.execute(pg.db)
    await sql`insert into changes.outbox values (1)`.execute(pg.db)
    expect(sortedMoves(await organizationMoves(pg.db, models, store, left, 'job-5')).map((command) => command.channel)).not.toContain('channels/1')
    const movedChannel = { resource: 'channels', key: '1', sequence: '1', operation: 'update', before: { id: 1, organization_id: 'a', member_ids: null }, after: { id: 1, organization_id: 'b', member_ids: null } } as never
    const reached = await organizationAudience(pg.db, models, store, [movedChannel])
    // b's members join it, and b's presence channel; she leaves before the channel's notice goes out; ann, still in a, hears it before leaving.
    const commands = changeCommands(models, [movedChannel], new Set(), reached, await departuresOf(pg.db, ['a']))
    expect(commands.map((command) => (command.kind === 'publish' ? `${command.event} ${command.channel}` : `${command.kind} ${command.channel} ${[...command.users].sort().join(',')}`))).toEqual([
      'add people/b carl,dora',
      'joined people',
      'add channels/1 carl,dora',
      'joined people',
      'remove channels/1 fay',
      'change channels/1',
      'remove channels/1 ann',
    ])

    // Her move goes through at last: it settles through the outbox's last change, whose dispatch may not have run yet.
    await settleDepartures(pg.db, 'changes', read)
    await pruneDepartures(pg.db, 'changes')
    expect(await departuresOf(pg.db, ['a'])).toEqual(new Map([['a', ['fay']]]))
    await sql`delete from changes.outbox`.execute(pg.db)
    await pruneDepartures(pg.db, 'changes')
    expect(await departuresOf(pg.db, ['a'])).toEqual(new Map())
    await sql`update channels set organization_id = 'a' where id = 1`.execute(pg.db)
  })

  it('settle only the departures a move read before it read who is in the organization, never one recorded after', async () => {
    const settled = async (read: Awaited<ReturnType<typeof departuresAt>>) => {
      await settleDepartures(pg.db, 'changes', read)
      await pruneDepartures(pg.db, 'changes')
      return departuresOf(pg.db, ['a'])
    }
    await sql`insert into auth.member values ('m7', 'a', 'gus', 'member')`.execute(pg.db)
    const joined = await queued()
    // His join's move reads no departure, then he leaves before it goes through: it settles nothing of his.
    const readByJoin = await departuresAt(pg.db, joined)
    await sql`delete from auth.member where id = 'm7'`.execute(pg.db)
    const left = await queued()
    expect(await settled(readByJoin)).toEqual(new Map([['a', ['gus']]]))
    // His leave's move reads that departure; he joins and leaves again before it goes through: the new one stays.
    const readByLeave = await departuresAt(pg.db, left)
    await sql`insert into auth.member values ('m7', 'a', 'gus', 'member')`.execute(pg.db)
    await sql`delete from auth.member where id = 'm7'`.execute(pg.db)
    await queued()
    expect(await settled(readByLeave)).toEqual(new Map([['a', ['gus']]]))
    // The last leave's move settles it, and with no change left to dispatch, it goes.
    expect(await settled(await departuresAt(pg.db, left))).toEqual(new Map())
  })

  it('read who a channel that moved to another organization names, from its list or its members table, and who of them is in that one', async () => {
    await pg.exec(`create table teams (id integer primary key, organization_id text not null);
      create table seats (id integer primary key, team_id integer not null, user_id text not null, left_at timestamptz);
      insert into teams values (1, 'b'); insert into seats values (1, 1, 'ann', null), (2, 1, 'carl', null), (3, 1, 'gone', now()), (4, 2, 'other', null)`)
    const teams = resource('teams').table('teams').fields({ id: f.integer(), organization_id: f.text() }).primaryKey((r) => r.id).tenant((r) => r.organization_id).live().toModel()
    const seats = resource('seats').table('seats').fields({ id: f.integer(), team_id: f.relation('teams'), user_id: f.text(), left_at: f.timestamp().optional() }).primaryKey((r) => r.id).softDelete((r) => r.left_at).live().toModel()
    const moving = relayModels({ channels: { channels: { members: { field: 'member_ids' } }, teams: { members: { resource: 'seats', channel: 'team_id', user: 'user_id' } } } }, [workspaceChannelsModel(), teams, seats])
    const batch = [
      change('channels', 'update', { before: { id: 2, organization_id: 'a', member_ids: ['ann', 'carl'] }, after: { id: 2, organization_id: 'b', member_ids: ['ann', 'carl'] } }),
      change('teams', 'update', { before: { id: 1, organization_id: 'a' }, after: { id: 1, organization_id: 'b' } }),
    ]
    const transfers = await organizationTransfers(pg.db, moving, store, batch)
    const commands = changeCommands(moving, batch, new Set(), undefined, undefined, false, transfers)
    expect(commands.map((command) => `${command.kind === 'publish' ? command.event : command.kind} ${command.channel} ${command.users?.join(',') ?? ''}`.trim())).toEqual([
      'add channels/2 carl', 'joined people carl', 'remove channels/2 ann', 'change channels/2',
      'add teams/1 carl', 'joined people carl', 'remove teams/1 ann', 'change teams/1',
    ])
    const edited = change('teams', 'update', { before: { id: 1, organization_id: 'b' }, after: { id: 1, organization_id: 'b' } })
    expect(await organizationTransfers(pg.db, moving, store, [edited])).toEqual({ joined: new Map(), members: new Map() })
  })

  it("find the channels someone left on a table whose columns share the names of the people the query reads", async () => {
    const rooms = resource('rooms').table('rooms').fields({ user: f.text(), organization: f.text(), member_ids: f.json().optional() }).primaryKey((r) => r.user).tenant((r) => r.organization).live().toModel()
    const listed = relayModels({ channels: { rooms: { members: { field: 'member_ids', organization: 'when-null' } } } }, [rooms]).channels.get('rooms')!.listed!
    await pg.exec(`create table rooms ("user" text primary key, organization text not null, member_ids jsonb); insert into rooms values ('r1', 'a', null), ('r2', 'a', '["fay"]'), ('r3', 'b', null)`)
    const { rows } = await departedChannels([['rooms', listed.model]], [{ organization: 'a', user: 'fay' }]).execute(pg.db)
    expect(rows.sort((a, b) => a.channel.localeCompare(b.channel))).toEqual([{ resource: 'rooms', channel: 'r1', user: 'fay' }, { resource: 'rooms', channel: 'r2', user: 'fay' }])
  })

  it('keep a presence change small in an organization of 10,000 members, and moving them all at once in small jobs and commands the relay takes', async () => {
    await queued()
    await sql`insert into channels values (6, 'big', null, null)`.execute(pg.db)
    await sql`insert into auth.member select 'big-' || g, 'big', md5(g::text), 'member' from generate_series(1, 10000) g`.execute(pg.db)
    const person = (await sql<{ user_id: string }>`select user_id from auth.member where organization_id = 'big' limit 1`.execute(pg.db)).rows[0]!.user_id
    const presenceModels = relayModels({ channels: { channels: { members: { field: 'member_ids', organization: 'when-null' } } }, presence: chatPresence }, [workspaceChannelsModel(), ...chatModels().filter((model) => model.name === 'presences')])
    const online = change('presences', 'update', { after: { user_id: person, status: 'online', since: '2026-12-11T10:00:00.000Z' } })
    const commands = presenceCommands(presenceModels, [online], { coMembers: new Map(), organizations: await presenceOrganizations(pg.db, presenceModels, store, [person]) })
    expect(commands.map((command) => command.channel)).toEqual(['people/big'])
    expect(JSON.stringify(commands).length).toBeLessThan(300)

    const jobs = (await sql<{ size: number }>`select octet_length(data::text) as size from jobs.job where name = ${relaySendJob}`.execute(pg.db)).rows
    expect(jobs).toHaveLength(10_000 / membersPerSend)
    expect(Math.max(...jobs.map((job) => job.size))).toBeLessThan(100 * 1024)
    const joined = await queued()
    expect(joined).toHaveLength(10000)
    const moves = await organizationMoves(pg.db, models, store, joined, 'job-6')
    expect(moves.flatMap((command) => (command.kind === 'add' ? command.users : [])).length).toBe(20000)
    expect(Math.max(...moves.map((command) => command.users?.length ?? 0))).toBe(maxCommandUsers)
    expect(Math.max(...moves.map((command) => JSON.stringify(command).length))).toBeLessThan(64 * 1024)
    await sql`delete from auth.member where organization_id = 'big'`.execute(pg.db)
    await sql`delete from channels where id = 6`.execute(pg.db)
    await queued()
    await sql`delete from relay.departures`.execute(pg.db)
  })

  it('move people by who is a member when their send runs, so a send queued before a removal and run after it removes', async () => {
    await queued()
    const sent: RelayCommand[] = []
    const moves = (db: unknown, pairs: readonly MemberPair[], id: string) => organizationMoves(db as never, models, store, pairs, id)
    const [send] = relayJobs({ settle: async () => {}, departures: async () => [], client: { send: async (command) => sent.push(command), closeSession: async () => 0 }, sessionEnd: async () => undefined, moves, report: vi.fn(), requestBytes: 65536 }).jobs
    await sql`insert into auth.member values ('m9', 'a', 'erin', 'member')`.execute(pg.db)
    const members = await queued()
    await sql`delete from auth.member where id = 'm9'`.execute(pg.db)
    await queued()
    await send!.options.run({ members } as never, { db: pg.db, job: { id: 'job-7' } } as never)
    expect(sortedMoves(sent)).toEqual(['channels/1', 'channels/2', 'channels/3', 'channels/5', 'people/a'].map((channel) => ({ kind: 'remove', channel, users: ['erin'] })))
    await sql`delete from relay.departures`.execute(pg.db)
  })

  it("reads the member table's triggers as current for the migration, and as ones to drop once no channel needs them", async () => {
    const member = { table: { schema: 'auth', name: 'member' }, input: { table: '"auth"."member"', organization: 'organization_id', user: 'user_id' } }
    const input = (organization: object) => ({ names: { sessions: '"session"' }, resources: { members: {}, ...organization } })
    const organization = relayModule.resourceReplaceables.find((replaceable) => replaceable.name === 'organization')!
    expect((await relayModule.read(pg.db, input({ organization: { member } })))?.resources?.organization).toEqual({ member: resourceEntry(organization, { sessions: '"session"' }, member) })
    const renamed = { ...member, input: { ...member.input, user: 'person_id' } }
    expect((await relayModule.read(pg.db, input({ organization: { member: renamed } })))?.resources?.organization).toEqual({ member: { ...resourceEntry(organization, { sessions: '"session"' }, renamed), digest: '' } })
    expect((await relayModule.read(pg.db, input({})))?.resources?.organization).toEqual({ member: { version: organization.version, digest: '', table: { schema: 'auth', name: 'member' } } })
  })

  it("read an organization's public channels through the tenant column's index", async () => {
    const plan = await pg.db.transaction().execute(async (trx) => {
      await sql`set local enable_seqscan = off`.execute(trx)
      return JSON.stringify((await sql`explain (costs off) select id from channels where organization_id = any(${['a']}) and member_ids is null and deleted_at is null`.execute(trx)).rows)
    })
    expect(plan).toContain('channels_public')
  })
})
