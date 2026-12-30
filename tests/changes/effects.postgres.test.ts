import { sql, type Kysely } from 'kysely'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { effect, f, resource, type Effect, type EffectChange } from '@protobase/schema'
import { createAdmin, effects, startJobs, type JobsRuntime } from '@protobase/server'
import { captureSchemaSql } from '@protobase/server/internal/migrations'
import { rerunEffect } from '@protobase/server/internal'
import { effectsInput, effectsModule } from '../../packages/server/src/effects/effects-module'
import { effectTriggers, effectTriggersSql } from '../../packages/server/src/effects/effects-sql'
import { claimPending, settlePending, stillHeld, takePending, takeRerun } from '../../packages/server/src/effects/pending-store'
import { openPostgresDatabase, postgresTemplateReady, statementTimeoutMs, type PostgresDatabase } from '../../test-support/postgres-database'

// Workers poll on real timers, which a busy machine stretches.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 })

type Domain = { id: number; name: string; target: string; records: unknown }

// Every batch the effect's run got, the names whose changes it refuses, and those it gives a handle the table refuses.
const runs: EffectChange<Domain>[][] = []
const refused = new Set<string>()
const badHandles = new Set<string>()

// Points each domain's name at its target, as one handle per domain; a domain that no longer owns one has none.
const domainDns: Effect = effect<typeof domains>({
  name: 'domain_dns',
  on: ['target'],
  when: 'active = true',
  maxAttempts: 2,
  async run(changes) {
    runs.push(changes)
    return changes.map((change) => {
      const name = (change.after ?? change.before)!.name
      if (refused.has(name)) return { ok: false, error: `refused ${name}` }
      if (badHandles.has(name)) return { ok: true, value: { wrong: name } }
      return { ok: true, value: change.after ? { record: `${change.after.name}->${change.after.target}` } : null }
    })
  },
})

const zones = resource('zones').table('zones').fields({ id: f.integer().readOnly().dbDefault(), name: f.text() }).primaryKey((r) => r.id)

const domains = resource('domains')
  .table('domains')
  .fields({
    id: f.integer().readOnly().dbDefault(),
    zone_id: f.integer(),
    name: f.text(),
    target: f.text(),
    note: f.text().optional(),
    active: f.boolean(),
    records: f.json().optional().readOnly().effect(domainDns),
  })
  .primaryKey((r) => r.id)

const models = [zones.toModel(), domains.toModel()]

// The changes the run got for the domain `id`, in order.
const changesOf = (id: number) => runs.flat().filter((change) => change.key === String(id))

describe.skipIf(!(await postgresTemplateReady('jobs')))('effects on Postgres', () => {
  let pg: PostgresDatabase
  let db: Kysely<any>
  let runtime: JobsRuntime
  let admin: Awaited<ReturnType<typeof createAdmin>>
  let zone: number
  const errors: unknown[] = []

  beforeAll(async () => {
    pg = await openPostgresDatabase('jobs')
    db = pg.db
    await pg.exec(`create table zones (id integer generated always as identity primary key, name text not null);
      create table domains (id integer generated always as identity primary key, zone_id integer not null references zones on delete cascade, name text not null,
        target text not null, note text, active boolean not null, records jsonb check (records is null or records ? 'record'))`)
    await pg.exec(captureSchemaSql(models))
    admin = await createAdmin({ resources: [zones, domains], db, authenticate: () => ({ user: { id: 'u1', roles: ['admin'] } }), options: { statementTimeoutMs } })
    runtime = await startJobs({ db, jobs: admin.jobs, pollSeconds: 0.5, shutdownSeconds: 5, onError: (error) => errors.push(error) })
    zone = (await sql<{ id: number }>`insert into zones (name) values ('test') returning id`.execute(db)).rows[0]!.id
  })

  afterAll(async () => {
    await runtime?.stop()
    await pg?.close()
    expect(errors).toEqual([])
  })

  const request = (path: string, init: RequestInit = {}) => admin.request(`/api/v1/${path}`, { ...init, headers: { 'content-type': 'application/json', ...init.headers } })
  const post = async (path: string, body: object) => {
    const response = await request(path, { method: 'POST', body: JSON.stringify(body) })
    expect(response.status).toBe(201)
    return (await response.json()) as { id: number }
  }
  const insert = async (name: string, values: { target?: string; active?: boolean; zone?: number } = {}) =>
    (await sql<{ id: number }>`insert into domains (zone_id, name, target, active) values (${values.zone ?? zone}, ${name}, ${values.target ?? 'x'}, ${values.active ?? true}) returning id`.execute(db)).rows[0]!.id
  const records = async (id: number) => (await sql<{ records: unknown }>`select records from domains where id = ${id}`.execute(db)).rows[0]?.records
  const settled = (id: number) => effects.settled(db, domains, id)

  it('runs on an insert through the API, writes the handle back, and the write-back runs nothing', async () => {
    const { id } = await post('domains', { zone_id: zone, name: 'api.test', target: 'x', active: true })
    await settled(id)
    expect(await records(id)).toEqual({ record: 'api.test->x' })
    // The write-back's own change is dispatched too, and runs nothing.
    await settled(id)
    expect(changesOf(id)).toEqual([{ key: String(id), before: null, after: expect.objectContaining({ name: 'api.test', target: 'x', records: null }), value: null }])
  })

  it('runs on an update of a field in on, with the handle it wrote, and not on an update of another field', async () => {
    const id = await insert('update.test')
    await settled(id)
    await sql`update domains set target = 'y' where id = ${id}`.execute(db)
    await settled(id)
    expect(await records(id)).toEqual({ record: 'update.test->y' })
    expect(changesOf(id).at(-1)).toEqual({ key: String(id), before: expect.objectContaining({ target: 'x' }), after: expect.objectContaining({ target: 'y' }), value: { record: 'update.test->x' } })
    await sql`update domains set note = 'seen' where id = ${id}`.execute(db)
    await settled(id)
    expect(changesOf(id)).toHaveLength(2)
  })

  it('runs the delete of an API delete, a SQL delete, a cascade delete and a delete with the capture off', async () => {
    const other = (await sql<{ id: number }>`insert into zones (name) values ('other') returning id`.execute(db)).rows[0]!.id
    const ids = { api: await insert('delete-api.test'), sql: await insert('delete-sql.test'), cascade: await insert('delete-cascade.test', { zone: other }), off: await insert('delete-off.test') }
    for (const id of Object.values(ids)) await settled(id)
    expect((await request(`domains/${ids.api}`, { method: 'DELETE', headers: { 'if-match': '*' } })).status).toBe(204)
    await sql`delete from domains where id = ${ids.sql}`.execute(db)
    await sql`delete from zones where id = ${other}`.execute(db)
    await db.transaction().execute(async (trx) => {
      await sql`set local changes.capture = 'off'`.execute(trx)
      await sql`delete from domains where id = ${ids.off}`.execute(trx)
    })
    for (const [name, id] of Object.entries(ids)) {
      await settled(id)
      expect(changesOf(id).at(-1)).toEqual({ key: String(id), before: expect.objectContaining({ name: `delete-${name}.test` }), after: null, value: { record: `delete-${name}.test->x` } })
    }
  })

  it('runs a hundred records inserted at once in one run', async () => {
    const before = runs.length
    const { rows } = await sql<{ id: number }>`insert into domains (zone_id, name, target, active) select ${zone}, 'bulk-' || n || '.test', 'x', true from generate_series(1, 100) n returning id`.execute(db)
    for (const { id } of rows) await settled(id)
    const keys = rows.map(({ id }) => String(id)).sort()
    expect(runs.slice(before).map((batch) => batch.map((change) => change.key).sort())).toEqual([keys])
  })

  it('retries a failed change alone, keeps it as a dead letter once it used its attempts, and runs it again on Retry', async () => {
    refused.add('bad.test')
    const before = runs.length
    const { rows } = await sql<{ id: number; name: string }>`insert into domains (zone_id, name, target, active) values (${zone}, 'bad.test', 'x', true), (${zone}, 'good.test', 'x', true) returning id, name`.execute(db)
    const bad = rows.find((row) => row.name === 'bad.test')!.id
    const good = rows.find((row) => row.name === 'good.test')!.id
    await expect(settled(bad)).rejects.toThrow(`The effects of domains ${bad} failed for good: domain_dns: refused bad.test`)
    expect(await records(good)).toEqual({ record: 'good.test->x' })
    expect(await records(bad)).toBeNull()
    // Both in the first run; the retry of the one that failed alone.
    expect(runs.slice(before).map((batch) => batch.map((change) => Number(change.key)).sort())).toEqual([[bad, good].sort(), [bad]])
    const listed = await request(`effect_dead_letters?filter=${encodeURIComponent(`key = "${bad}"`)}`)
    const [letter] = ((await listed.json()) as { items: { id: string; effect: string; attempts: number; error: string }[] }).items
    expect(letter).toMatchObject({ effect: 'domain_dns', attempts: 2, error: 'refused bad.test' })
    refused.delete('bad.test')
    expect((await request(`effect_dead_letters/${letter!.id}`, { method: 'PATCH', headers: { 'if-match': '*' }, body: JSON.stringify({ retry: true }) })).status).toBe(200)
    await settled(bad)
    expect(await records(bad)).toEqual({ record: 'bad.test->x' })
    expect((await sql`select 1 from effects.dead where key = ${String(bad)}`.execute(db)).rows).toEqual([])
  })

  it('fails alone a change whose handle the table refuses, and writes back the others of its run', async () => {
    badHandles.add('bad-handle.test')
    const { rows } = await sql<{ id: number; name: string }>`insert into domains (zone_id, name, target, active) values (${zone}, 'bad-handle.test', 'x', true), (${zone}, 'good-handle.test', 'x', true) returning id, name`.execute(db)
    const bad = rows.find((row) => row.name === 'bad-handle.test')!.id
    const good = rows.find((row) => row.name === 'good-handle.test')!.id
    await settled(good)
    expect(await records(good)).toEqual({ record: 'good-handle.test->x' })
    await expect(settled(bad)).rejects.toThrow(`The effects of domains ${bad} failed for good: domain_dns: The handle could not be written back: new row for relation "domains" violates check constraint`)
    expect(await records(bad)).toBeNull()
    badHandles.delete('bad-handle.test')
    await sql`delete from domains where id = ${bad}`.execute(db)
    await settled(bad)
  })

  it('keeps a dead letter that settled reports until a later change of its record is brought in step, which deletes it', async () => {
    refused.add('overtaken.test')
    const id = await insert('overtaken.test')
    await expect(settled(id)).rejects.toThrow('failed for good: domain_dns: refused overtaken.test')
    // Waiting after the change failed reports it too.
    await expect(settled(id)).rejects.toThrow('failed for good: domain_dns: refused overtaken.test')
    refused.delete('overtaken.test')
    await sql`update domains set target = 'y' where id = ${id}`.execute(db)
    await settled(id)
    expect(await records(id)).toEqual({ record: 'overtaken.test->y' })
    expect((await sql`select 1 from effects.dead where key = ${String(id)}`.execute(db)).rows).toEqual([])
  })

  it('creates as when comes to hold and deletes as it stops holding, clearing the handle', async () => {
    const id = await insert('when.test', { active: false })
    await settled(id)
    expect(changesOf(id)).toEqual([])
    await sql`update domains set active = true where id = ${id}`.execute(db)
    await settled(id)
    expect(await records(id)).toEqual({ record: 'when.test->x' })
    await sql`update domains set active = false where id = ${id}`.execute(db)
    await settled(id)
    expect(await records(id)).toBeNull()
    expect(changesOf(id).map(({ before, after, value }) => [Boolean(before), Boolean(after), value])).toEqual([[false, true, null], [true, false, { record: 'when.test->x' }]])
  })

  it('reruns every record that owns its objects as an update from the record to itself', async () => {
    const id = await insert('rerun.test', { target: 'z' })
    await settled(id)
    const owned = Number((await sql<{ count: string }>`select count(*) from domains where active`.execute(db)).rows[0]!.count)
    expect(await rerunEffect(db, models, 'domain_dns')).toBe(owned)
    await settled(id)
    const last = changesOf(id).at(-1)!
    expect(last.before).toEqual(last.after)
    expect(last).toMatchObject({ after: { name: 'rerun.test', records: { record: 'rerun.test->z' } }, value: { record: 'rerun.test->z' } })
    await expect(rerunEffect(db, models, 'nope')).rejects.toThrow('The project has no effect "nope": it has domain_dns')
  })

  it('reads each page of a rerun locked, so a change being made to one of its records lands after it', async () => {
    const id = await insert('locked.test')
    await settled(id)
    let finished = false
    let rerun: Promise<number> | undefined
    await db.transaction().execute(async (trx) => {
      await sql`update domains set target = 'later' where id = ${id}`.execute(trx)
      rerun = rerunEffect(db, models, 'domain_dns').then((count) => ((finished = true), count))
      await new Promise((resolve) => setTimeout(resolve, 300))
      expect(finished).toBe(false)
    })
    await rerun
    await settled(id)
    expect(changesOf(id).at(-1)!.after).toMatchObject({ target: 'later' })
    expect(await records(id)).toEqual({ record: 'locked.test->later' })
  })

  it('refuses to truncate a table with effects', async () => {
    await expect(sql`truncate domains`.execute(db)).rejects.toThrow('Cannot truncate public.domains, which has effects')
  })

  it('keeps one change per record, from what the effect last acted on to the newest, and drops one older than it keeps', async () => {
    const a = { id: 1, target: 'a' }
    const b = { id: 1, target: 'b' }
    const c = { id: 1, target: 'c' }
    const pending = async () => (await sql`select key, before, after, sequence::text from effects.pending where effect = 'folds' order by key`.execute(db)).rows
    await takePending(db, [{ effect: 'folds', key: '1', before: a, after: b, sequence: '10' }])
    await takePending(db, [{ effect: 'folds', key: '1', before: b, after: c, sequence: '11' }])
    await takePending(db, [{ effect: 'folds', key: '1', before: a, after: a, sequence: '9' }])
    // Inserted and deleted before any run: nothing is left to do.
    await takePending(db, [{ effect: 'folds', key: '2', before: null, after: a, sequence: '12' }])
    await takePending(db, [{ effect: 'folds', key: '2', before: a, after: null, sequence: '13' }])
    expect(await pending()).toEqual([{ key: '1', before: a, after: c, sequence: '11' }])
  })

  it('lets a run finish only the changes its claim still holds, not those another run took over after its hold', async () => {
    await takePending(db, [{ effect: 'fenced', key: '1', before: null, after: { id: 1 }, sequence: '20' }])
    const [first] = await claimPending(db, 'fenced', { retries: false, limit: 1, seconds: 0 })
    const [second] = await claimPending(db, 'fenced', { retries: false, limit: 1, seconds: 60 })
    expect(second!.claim).not.toBe(first!.claim)
    expect(await stillHeld(db, 'fenced', [first!])).toEqual(new Set())
    expect(await stillHeld(db, 'fenced', [second!])).toEqual(new Set(['1']))
  })

  it('runs a change once more after its run when a rerun comes while the run holds it', async () => {
    const record = { id: 1, target: 'a' }
    await takePending(db, [{ effect: 'held', key: '1', before: null, after: record, sequence: '30' }])
    const [claimed] = await claimPending(db, 'held', { retries: false, limit: 1, seconds: 60 })
    await takeRerun(db, [{ effect: 'held', key: '1', before: record, after: record, sequence: '0' }])
    expect(await settlePending(db, 'held', [{ key: '1', sequence: claimed!.sequence, before: record }])).toBe(1)
    const { rows } = await sql`select before, after, claimed_until, rerun from effects.pending where effect = 'held'`.execute(db)
    expect(rows).toEqual([{ before: record, after: record, claimed_until: null, rerun: false }])
  })

  it('reads the triggers of tables no resource with effects has by their schema and name', async () => {
    const items = (schema: string) =>
      resource(`${schema}_items`).table(`${schema}.items`).fields({ id: f.integer(), name: f.text() }).primaryKey((r) => r.id).effects([effect.each({ name: `${schema}_sync`, on: ['name'], delete: () => undefined })]).toModel()
    await pg.exec(`create schema a; create schema b; create table a.items (id integer primary key, name text); create table b.items (id integer primary key, name text);
      ${effectTriggersSql(effectTriggers(items('a')))} ${effectTriggersSql(effectTriggers(items('b')))}`)
    const read = await effectsModule.read(db, effectsInput([]))
    expect(Object.keys(read!.resources!.triggers!)).toEqual(expect.arrayContaining(['a.items', 'b.items']))
  })
})
