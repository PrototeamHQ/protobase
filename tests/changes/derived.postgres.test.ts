import { sql, type Kysely } from 'kysely'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { f, resource } from '@protobase/schema'
import type { ResourceModel } from '@protobase/schema'
import { createAdmin, startJobs, type DerivedCompute, type JobsRuntime } from '@protobase/server'
import { captureSchemaSql, derivedSchemaSql, neededModules } from '@protobase/server/internal/migrations'
import { moduleDifference, retiredDifference, schemaModules, type ModuleModel } from '@protobase/server/internal'
import { fieldTypes } from '../../packages/server/src/derived/affected'
import { claim, keep, markStale } from '../../packages/server/src/derived/derived-state'
import { runDerived } from '../../packages/server/src/derived/run-derived'
import { openPostgresDatabase, postgresTemplateReady, statementTimeoutMs, type PostgresDatabase } from '../../test-support/postgres-database'

// The derived module as the snapshot holds it once `migration` wrote it for `models` after `applied`.
const written = (models: ResourceModel[], applied: ModuleModel | undefined) => {
  const input = neededModules({ models, views: [], jobs: [], signIn: false }).derived
  return input ? moduleDifference(schemaModules.derived, input, applied) : retiredDifference(schemaModules.derived, applied!)
}

// Workers poll on real timers, which a busy machine stretches.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 })

const objectives = resource('objectives')
  .table('objectives')
  .fields({ id: f.integer().readOnly(), title: f.text(), verdict: f.text().optional().readOnly() })
  .primaryKey((r) => r.id)
  .derived('verdict', { into: (r) => r.verdict, reads: ['tasks'] })

const tasks = resource('tasks')
  .table('tasks')
  .fields({ id: f.integer().readOnly(), objectiveId: f.integer(), status: f.text(), createdAt: f.timestamp().readOnly() })
  .primaryKey((r) => r.id)

// Run while the function runs for that record, after its read: a change that lands meanwhile.
let duringRun: { key: string; run: () => Promise<void> } | undefined

// How many times each record's function ran.
const runs = new Map<string, number>()

// "late" once an open task is older than two hours, "open" while any is open, else "done": the oldest open task decides.
const verdict: DerivedCompute = async (key, { db, clock }) => {
  runs.set(key, (runs.get(key) ?? 0) + 1)
  const oldest = await db.selectFrom('tasks').select(['created_at']).where('objective_id', '=', Number(key)).where('status', '=', 'open').orderBy('created_at').limit(1).executeTakeFirst()
  const interfere = duringRun?.key === key ? duringRun : undefined
  if (interfere) duringRun = undefined
  await interfere?.run()
  if (!oldest) return 'done'
  return clock.olderThan(oldest.created_at, '2 hours') ? 'late' : 'open'
}

describe.skipIf(!(await postgresTemplateReady('jobs')))('derived values on Postgres', () => {
  let pg: PostgresDatabase
  let db: Kysely<any>
  let runtime: JobsRuntime
  let admin: Awaited<ReturnType<typeof createAdmin>>
  let applied: ModuleModel | undefined
  const errors: unknown[] = []

  beforeAll(async () => {
    pg = await openPostgresDatabase('jobs')
    db = pg.db
    await pg.exec(`create table objectives (id integer generated always as identity primary key, title text not null, verdict text);
      create table tasks (id integer generated always as identity primary key, objective_id integer not null, status text not null, created_at timestamptz not null default now())`)
    const models = [objectives.toModel(), tasks.toModel()]
    expect(await schemaModules.derived.read(db, neededModules({ models, views: [], jobs: [], signIn: false }).derived!)).toBeUndefined()
    await pg.exec(captureSchemaSql(models))
    const first = written(models, undefined)
    await pg.exec(first.sql!)
    applied = first.model
    expect(written(models, applied).sql).toBeUndefined()
    admin = await createAdmin({ resources: [objectives, tasks], db, authenticate: () => ({ user: { id: 'u1', roles: ['admin'] } }), derived: { 'objectives.verdict': verdict }, options: { statementTimeoutMs } })
    runtime = await startJobs({ db, jobs: admin.jobs, pollSeconds: 0.5, shutdownSeconds: 5, onError: (error) => errors.push(error) })
  })

  afterAll(async () => {
    await runtime?.stop()
    await pg?.close()
    expect(errors).toEqual([])
  })

  const post = async (path: string, body: object) => {
    const response = await admin.request(`/api/v1/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    expect(response.status).toBe(201)
    return (await response.json()) as { id: number }
  }
  const state = async (id: number) =>
    (await sql<{ verdict: string | null; xmin: string; status: string; version: string; computed_at: Date }>`select o.verdict, o.xmin::text as xmin, v.status, v.version::text as version, v.computed_at from objectives o
      join derived.values v on v.name = 'objectives.verdict' and v.key = o.id::text where o.id = ${id}`.execute(db)).rows[0]
  const settled = (id: number, value: string) => vi.waitFor(async () => {
    const found = await state(id)
    expect(found).toMatchObject({ verdict: value, status: 'current' })
    return found!
  }, { timeout: 20_000, interval: 100 })

  it('computes a new record, and follows the writes through the API that touch what it read', async () => {
    const objective = await post('objectives', { title: 'Ship' })
    await settled(objective.id, 'done')
    const task = await post('tasks', { objectiveId: objective.id, status: 'open' })
    await settled(objective.id, 'open')
    const etag = (await admin.request(`/api/v1/tasks/${task.id}`)).headers.get('etag')!
    const patched = await admin.request(`/api/v1/tasks/${task.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json', 'if-match': etag }, body: JSON.stringify({ status: 'closed' }) })
    expect(patched.status).toBe(200)
    await settled(objective.id, 'done')
  })

  it('writes nothing when a run gives the same value, and runs for no change to another record', async () => {
    const objective = await post('objectives', { title: 'Plan' })
    const other = await post('objectives', { title: 'Other' })
    await post('tasks', { objectiveId: objective.id, status: 'open' })
    const before = await settled(objective.id, 'open')
    const otherBefore = await settled(other.id, 'done')
    await post('tasks', { objectiveId: objective.id, status: 'open' })
    await vi.waitFor(async () => expect((await state(objective.id))!.computed_at.getTime()).toBeGreaterThan(before.computed_at.getTime()), { timeout: 20_000, interval: 100 })
    expect(await state(objective.id)).toMatchObject({ verdict: 'open', xmin: before.xmin })
    expect((await state(other.id))!.computed_at).toEqual(otherBefore.computed_at)
  })

  it('computes again when a change lands while it runs', async () => {
    const objective = await post('objectives', { title: 'Race' })
    const before = await settled(objective.id, 'done')
    let ran = false
    // The run reads the open task, which is closed before it ends: kept, its "open" would be stale.
    duringRun = { key: String(objective.id), run: async () => void (await sql`update tasks set status = 'closed' where objective_id = ${objective.id}`.execute(db), (ran = true)) }
    await sql`insert into tasks (objective_id, status) values (${objective.id}, 'open')`.execute(db)
    await vi.waitFor(async () => {
      expect(ran).toBe(true)
      const found = await state(objective.id)
      expect(found).toMatchObject({ verdict: 'done', status: 'current' })
      expect(found!.computed_at.getTime()).toBeGreaterThan(before.computed_at.getTime())
    }, { timeout: 20_000, interval: 100 })
  })

  it('computes again when a change lands during a record\'s first run, before its reads are kept', async () => {
    const objective = await post('objectives', { title: 'First' })
    let ran = false
    // The run read no task; the dispatch of the new one finds no kept read of it, only the run under way.
    duringRun = {
      key: String(objective.id),
      run: async () => {
        await sql`insert into tasks (objective_id, status) values (${objective.id}, 'open')`.execute(db)
        // Gives the dispatch up to 10 seconds to keep the change for the run; without that the run keeps its stale "done".
        let held = false
        for (let tries = 0; tries < 100 && !held; tries++) {
          const { rows } = await sql`select 1 from derived.pending where name = 'objectives.verdict' and key = ${String(objective.id)}`.execute(db)
          held = rows.length > 0
          if (!held) await new Promise((resolve) => setTimeout(resolve, 100))
        }
        expect(held).toBe(true)
        ran = true
      },
    }
    await vi.waitFor(() => expect(ran).toBe(true), { timeout: 20_000, interval: 100 })
    await settled(objective.id, 'open')
  })

  it('keeps a run\'s result when a change meanwhile touches none of its reads', async () => {
    const objective = await post('objectives', { title: 'Calm' })
    const other = await post('objectives', { title: 'Busy' })
    await settled(objective.id, 'done')
    await settled(other.id, 'done')
    let atChange: number | undefined
    const key = String(objective.id)
    // A task of another objective lands while it runs: it reads only its own objective's tasks.
    duringRun = { key, run: async () => void (await sql`insert into tasks (objective_id, status) values (${other.id}, 'open')`.execute(db), (atChange = runs.get(key))) }
    await sql`insert into tasks (objective_id, status) values (${objective.id}, 'open')`.execute(db)
    await settled(other.id, 'open')
    await settled(objective.id, 'open')
    expect(atChange).toBeDefined()
    expect(runs.get(key)).toBe(atChange)
  })

  it('gives a record deleted and made again a version its old runs never had', async () => {
    const objective = await post('objectives', { title: 'Again' })
    const before = await settled(objective.id, 'done')
    await sql`delete from objectives where id = ${objective.id}`.execute(db)
    await vi.waitFor(async () => expect(await sql`select 1 from derived.values where name = 'objectives.verdict' and key = ${String(objective.id)}`.execute(db)).toMatchObject({ rows: [] }), { timeout: 20_000, interval: 100 })
    await sql`insert into objectives (id, title) overriding system value values (${objective.id}, 'Again')`.execute(db)
    const after = await settled(objective.id, 'done')
    expect(BigInt(after.version)).toBeGreaterThan(BigInt(before.version))
  })

  it('keeps no result of a run that a later run of the same record overtook, whichever ends first', async () => {
    const { id } = await post('objectives', { title: 'Overlap' })
    await settled(id, 'done')
    const ref = { name: 'objectives.verdict', key: String(id) }
    const typesOf = (resource: string) => fieldTypes((resource === 'tasks' ? tasks : objectives).toModel())
    const result = (value: string) => ({ value, reads: [], flipsAt: undefined })
    const keeps = async (version: string, value: string) => db.transaction().execute((trx) => keep(trx, ref, version, result(value), typesOf))
    const earlier = (await claim(db, ref))!
    const later = (await claim(db, ref))!
    expect(later).not.toBe(earlier)
    expect(await keeps(later, 'open')).toBe('changed')
    expect(await keeps(earlier, 'done')).toBe('dropped')
    const overtaken = (await claim(db, ref))!
    const last = (await claim(db, ref))!
    expect(await keeps(overtaken, 'done')).toBe('dropped')
    expect(await keeps(last, 'done')).toBe('changed')
  })

  it('refuses a write before it happens, whether the queries are analysed or not', async () => {
    const { id } = await post('objectives', { title: 'Write' })
    await sql`insert into tasks (objective_id, status) values (${id}, 'open')`.execute(db)
    const models = [objectives.toModel(), tasks.toModel()]
    const input = { label: 'Derived value objectives.verdict', db, now: new Date(), models, appModels: models, signal: new AbortController().signal }
    const write: DerivedCompute = (key, { db }) => db.deleteFrom('tasks').where('objective_id', '=', Number(key)).execute()
    for (const track of [true, false]) await expect(runDerived(write, String(id), { ...input, track })).rejects.toThrow('read-only transaction')
    expect((await sql`select 1 from tasks where objective_id = ${id}`.execute(db)).rows).toHaveLength(1)
  })

  it('computes again when a time check flips', async () => {
    const objective = await post('objectives', { title: 'Clock' })
    await sql`insert into tasks (objective_id, status, created_at) values (${objective.id}, 'open', now() - interval '2 hours' + interval '3 seconds')`.execute(db)
    await settled(objective.id, 'open')
    await settled(objective.id, 'late')
  })

  it('is read by a baseline as its first step with each value declared, and refused without the version sequence and pending table, which no step records', async () => {
    const models = [objectives.toModel(), tasks.toModel()]
    const input = neededModules({ models, views: [], jobs: [], signIn: false }).derived!
    expect(moduleDifference(schemaModules.derived, input, await schemaModules.derived.read(db, input)).sql).toBeUndefined()
    await pg.exec('alter sequence derived.versions rename to versions_kept')
    await expect(schemaModules.derived.read(db, input)).rejects.toThrow('The derived schema lacks its versions sequence, pending table or indexes')
    await pg.exec('alter sequence derived.versions_kept rename to versions')
  })

  it('forgets a derived value no longer declared, so declaring it again fills it again', async () => {
    const models = [objectives.toModel(), tasks.toModel()]
    const removal = written([{ ...models[0]!, derived: [] }, models[1]!], applied).sql
    expect(removal).toContain(`delete from "derived"."declared" where "name" = 'objectives.verdict'`)
    await pg.exec(removal!)
    applied = written([{ ...models[0]!, derived: [] }, models[1]!], applied).model
    expect(await sql`select 1 from derived.values where name = 'objectives.verdict'`.execute(db)).toMatchObject({ rows: [] })
    // A worker that started before the removal brings no state back.
    const ref = { name: 'objectives.verdict', key: '1' }
    expect(await claim(db, ref)).toBeUndefined()
    await markStale(db, [ref])
    expect(await sql`select 1 from derived.values where name = 'objectives.verdict'`.execute(db)).toMatchObject({ rows: [] })
    expect(written(models, applied).sql).toContain(`select jobs.enqueue('derived.fill'`)
  })
})

describe.skipIf(!(await postgresTemplateReady('jobs')))('filling a newly declared value on Postgres', () => {
  it('queues every one of 1,200 records, past the first page, while records of a page already read are deleted', async () => {
    const pg = await openPostgresDatabase('jobs')
    const { db } = pg
    await pg.exec(`create table objectives (id integer generated always as identity primary key, title text not null, verdict text);
      create table tasks (id integer generated always as identity primary key, objective_id integer not null, status text not null, created_at timestamptz not null default now());
      insert into objectives (title) select 'Objective ' || i from generate_series(1, 1200) i`)
    const models = [objectives.toModel(), tasks.toModel()]
    await pg.exec(captureSchemaSql(models))
    await pg.exec(derivedSchemaSql(models))
    // Once the first page is queued, ten of its records go: paging by offset would then pass over ten of the next page.
    await pg.exec(`create table deleted_once (done boolean);
      create function delete_once() returns trigger language plpgsql as $$ begin
        if not exists (select from deleted_once) then insert into deleted_once values (true); delete from objectives where id <= 10; end if;
        return null;
      end $$;
      create trigger delete_once after insert on derived.values for each statement execute function delete_once()`)
    const admin = await createAdmin({ resources: [objectives, tasks], db, authenticate: () => ({ user: { id: 'u1', roles: ['admin'] } }), derived: { 'objectives.verdict': verdict }, options: { statementTimeoutMs } })
    const runtime = await startJobs({ db, jobs: admin.jobs, work: false, onError: (error) => { throw error } })
    try {
      const fill = admin.jobs.find((job) => job.name === 'derived.fill')!
      await fill.options.run({ name: 'objectives.verdict' }, { db } as never)
    } finally {
      await runtime.stop()
    }
    const { rows } = await sql<{ missing: number; queued: number }>`select count(*) filter (where v.key is null)::int as missing, count(j.id)::int as queued from objectives o
      left join derived.values v on v.name = 'objectives.verdict' and v.key = o.id::text
      left join jobs.job j on j.name = 'derived.compute' and j.singleton_key = 'change:objectives.verdict:' || o.id`.execute(db)
    expect(rows).toEqual([{ missing: 0, queued: 1190 }])
  })
})
