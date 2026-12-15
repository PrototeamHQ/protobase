import { Kysely, PostgresDialect, sql } from 'kysely'
import { PgBoss } from 'pg-boss'
import { scopedDb } from '@protobase/query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { defineJob } from '../src/jobs/define-job'
import type { JobDefinition } from '../src/jobs/job-types'
import { FatalJobError } from '../src/jobs/run-job'
import { startJobs, type JobsRuntime, type StartJobsOptions } from '../src/jobs/runtime'
import { openPostgresDatabase, postgresTemplateReady } from '../../../test-support/postgres-database'

// The jobs runtime on real Postgres, whose workers poll and retry on real timers, which a recording cannot replay and a
// busy machine stretches. The schema and enqueueing from SQL are in jobs-schema.test.ts; committing with the caller's
// transaction, retries, group order and a graceful stop in tests/jobs/jobs-scenarios.ts.
vi.setConfig({ testTimeout: 30_000 })

const ready = await postgresTemplateReady('jobs')

let runtime: JobsRuntime | undefined
afterEach(async () => {
  await runtime?.stop()
  runtime = undefined
  vi.restoreAllMocks()
})

const jobsDb = async () => (await openPostgresDatabase('jobs')).db

const start = async (db: Kysely<any>, jobs: JobDefinition[], options: Partial<StartJobsOptions> = {}) => {
  const errors: unknown[] = []
  runtime = await startJobs({ db, jobs, pollSeconds: 0.5, shutdownSeconds: 5, onError: (error) => errors.push(error), ...options })
  return errors
}

const stop = async () => {
  await runtime!.stop()
  runtime = undefined
}

type Row = { state: string; retry_count: number; data: unknown; output: Record<string, unknown> | null; priority: number; singleton_key: string | null }

const row = async (db: Kysely<any>, id: string) => (await sql<Row>`select * from jobs.job where id = ${id}`.execute(db)).rows[0]

const until = (check: () => unknown, timeout = 10_000) => vi.waitFor(check, { timeout, interval: 20 })

describe.skipIf(!ready)('enqueue and run', () => {
  it('runs a job enqueued outside a transaction at once, with its payload checked', async () => {
    const db = await jobsDb()
    const seen: unknown[] = []
    const job = defineJob({ name: 'send-invoice', payload: z.object({ invoiceId: z.number() }), run: (payload, { job }) => { seen.push({ payload, attempt: job.attempt }) } })
    // A poll far away, so only the wake from the enqueue runs it in time.
    await start(db, [job], { pollSeconds: 30 })
    const id = await job.enqueue(db, { invoiceId: 1 })
    await until(() => expect(seen).toEqual([{ payload: { invoiceId: 1 }, attempt: 1 }]), 10_000)
    await until(async () => expect((await row(db, id))!.state).toBe('completed'))
    await expect(job.enqueue(db, { invoiceId: 'x' } as never)).rejects.toThrow('Job "send-invoice" has an invalid payload: invoiceId:')
  })

  it("sends a job's mail with the mailer the jobs started with", async () => {
    const db = await jobsDb()
    const sent: unknown[] = []
    const job = defineJob({ name: 'welcome', run: async (_, { mail }) => { await mail?.send({ to: 'anna@example.com', subject: 'Welcome', text: 'Hello' }) } })
    await start(db, [job], { mailer: { send: async (message) => { sent.push(message); return {} } } })
    await job.enqueue(db)
    await until(() => expect(sent).toEqual([{ to: 'anna@example.com', subject: 'Welcome', text: 'Hello' }]))
  })

  it('refuses a job that is not among the jobs started', async () => {
    const db = await jobsDb()
    await start(db, [defineJob({ name: 'a', run: () => {} })])
    await expect(defineJob({ name: 'b', run: () => {} }).enqueue(db)).rejects.toThrow('Job "b" is not among the app\'s jobs')
  })
})

describe.skipIf(!ready)('waking', () => {
  it('wakes one lane of the worker per job enqueued, each enqueue another lane', async () => {
    const db = await jobsDb()
    const job = defineJob({ name: 'woken', concurrency: 4, run: () => {} })
    await start(db, [job])
    const notified = vi.spyOn(PgBoss.prototype, 'notifyWorker')
    // Due later, so no lane runs one and wakes itself for its next fetch, which the counts below would take in.
    const later = { delay: '1 hour' }
    await job.enqueue(db, undefined, later)
    await job.enqueue(db, undefined, later)
    expect(notified).toHaveBeenCalledTimes(2)
    expect(new Set(notified.mock.calls.flat()).size).toBe(2)
    notified.mockClear()
    // A key listed twice is one job.
    await job.enqueueMany(db, [{ options: { key: 'k', ...later } }, { options: { key: 'k', ...later } }, { options: later }])
    expect(notified.mock.calls).toHaveLength(2)
  })

  it("drains an ordered group's backlog as fast as its jobs run, not one job per poll, in order", async () => {
    const db = await jobsDb()
    const jobs = 6
    const runMs = 50
    const pollSeconds = 2
    const done: number[] = []
    const job = defineJob({
      name: 'ordered-backlog',
      ordered: true,
      payload: z.object({ index: z.number() }),
      run: async ({ index }) => {
        await new Promise((resolve) => setTimeout(resolve, runMs))
        done.push(index)
      },
    })
    await start(db, [job], { pollSeconds })
    const started = Date.now()
    // One call wakes the one lane once: each job after the first is found only by the lane fetching again.
    await job.enqueueMany(db, Array.from({ length: jobs }, (_, index) => ({ payload: { index }, options: { group: 'g' } })))
    await until(() => expect(done).toHaveLength(jobs))
    expect(done).toEqual([0, 1, 2, 3, 4, 5])
    // One job per poll would take (jobs - 1) polls, 10 s.
    expect(Date.now() - started).toBeLessThan(jobs * runMs + pollSeconds * 1000)
  })
})

describe.skipIf(!ready)('keys', () => {
  it('keeps one waiting job per key: dedupe keeps it, replace takes the new payload', async () => {
    const db = await jobsDb()
    const job = defineJob({ name: 'refresh', payload: z.object({ v: z.number() }), run: () => {} })
    await start(db, [job], { work: false })
    const first = await job.enqueue(db, { v: 1 }, { key: 'customer:7' })
    expect(await job.enqueue(db, { v: 2 }, { key: 'customer:7' })).toBe(first)
    expect((await row(db, first))!.data).toEqual({ v: 1 })
    expect(await job.enqueue(db, { v: 3 }, { key: 'customer:7', mode: 'replace', priority: 5 })).toBe(first)
    expect(await row(db, first)).toMatchObject({ data: { v: 3 }, priority: 5 })
    expect(await job.enqueue(db, { v: 4 }, { key: 'customer:8' })).not.toBe(first)
    const fromSql = await sql<{ id: string }>`select jobs.enqueue('refresh', '{"v": 5}', key => 'customer:7') as id`.execute(db)
    expect(fromSql.rows[0]!.id).toBe(first)
  })

  it('keeps the job a replace put there while a dedupe enqueued, at its time', async () => {
    const db = await jobsDb()
    const job = defineJob({ name: 'refresh', payload: z.object({ v: z.number() }), run: () => {} })
    await start(db, [job], { work: false })
    const later = new Date(Date.now() + 3_600_000)
    // The replace's job waits uncommitted while the dedupe inserts, so the dedupe meets it only on its insert.
    const { replaced, deduped } = await db.transaction().execute(async (trx) => {
      const replaced = await job.enqueue(trx, { v: 1 }, { key: 'run:1', mode: 'replace', runAt: new Date() })
      const deduped = job.enqueue(db, { v: 2 }, { key: 'run:1', runAt: later })
      await until(async () => expect((await sql`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`.execute(db)).rows).toHaveLength(1))
      return { replaced, deduped: { promise: deduped } }
    })
    expect(await deduped.promise).toBe(replaced)
    const kept = (await sql<{ data: unknown; start_after: Date }>`select data, start_after from jobs.job where id = ${replaced}`.execute(db)).rows[0]!
    expect(kept.data).toEqual({ v: 1 })
    expect(kept.start_after.getTime()).toBeLessThan(later.getTime() - 60_000)
  })

  it('enqueues a new job once the waiting one runs', async () => {
    const db = await jobsDb()
    let release!: () => void
    const running = new Promise<void>((resolve) => { release = resolve })
    const started: number[] = []
    const job = defineJob({ name: 'refresh', payload: z.object({ v: z.number() }), run: async ({ v }) => { started.push(v); if (v === 1) await running } })
    await start(db, [job])
    const first = await job.enqueue(db, { v: 1 }, { key: 'k' })
    await until(() => expect(started).toEqual([1]))
    const second = await job.enqueue(db, { v: 2 }, { key: 'k' })
    expect(second).not.toBe(first)
    release()
    await until(() => expect(started).toEqual([1, 2]))
  })
})

describe.skipIf(!ready)('many at once', () => {
  const many = Array.from({ length: 150 }, (_, index) => index)

  it('enqueues 150 jobs in one call, each payload checked first, and runs every one', async () => {
    const db = await jobsDb()
    const seen: number[] = []
    const job = defineJob({ name: 'many', concurrency: 25, payload: z.object({ index: z.number() }), run: ({ index }) => { seen.push(index) } })
    await start(db, [job])
    await expect(job.enqueueMany(db, [{ payload: { index: 0 } }, { payload: { index: 'x' } as never }])).rejects.toThrow('Job "many" has an invalid payload')
    expect((await sql`select 1 from jobs.job where name = 'many'`.execute(db)).rows).toEqual([])
    const ids = await job.enqueueMany(db, many.map((index) => ({ payload: { index }, ...(index === 0 && { options: { delay: '1 hour', priority: 3 } }) })))
    expect(new Set(ids).size).toBe(150)
    expect(await row(db, ids[0]!)).toMatchObject({ data: { index: 0 }, priority: 3, state: 'created' })
    await until(() => expect(seen.sort((a, b) => a - b)).toEqual(many.slice(1)), 20_000)
    await expect(job.enqueueMany(db, [{ payload: { index: 1 }, options: { key: 'k', mode: 'replace' } }])).rejects.toThrow('enqueueMany keeps a waiting job of a key')
  })

  it('keeps one waiting job per key, for a key listed twice and for one already waiting', async () => {
    const db = await jobsDb()
    const job = defineJob({ name: 'refresh', payload: z.object({ v: z.number() }), run: () => {} })
    await start(db, [job], { work: false })
    const waiting = await job.enqueue(db, { v: -1 }, { key: 'customer:0' })
    const later = new Date(Date.now() + 3_600_000)
    const ids = await job.enqueueMany(db, [...many.map((v) => ({ payload: { v }, options: { key: `customer:${v}`, runAt: later } })), { payload: { v: 999 }, options: { key: 'customer:149', delay: 60 } }])
    expect(ids[0]).toBe(waiting)
    expect(ids[150]).toBe(ids[149])
    const { rows } = await sql<{ jobs: number; keys: number; later: number }>`select count(*)::int as jobs, count(distinct singleton_key)::int as keys,
      count(*) filter (where start_after = ${later})::int as later from jobs.job where name = 'refresh'`.execute(db)
    expect(rows).toEqual([{ jobs: 150, keys: 150, later: 149 }])
    expect((await row(db, ids[149]!))!.data).toEqual({ v: 149 })
  })

  // pg-boss runs a group's jobs by their transaction's start, then by id, one at a time: the ids rise in the list's order.
  it('gives 150 jobs of one group enqueued in one call ids in the order of the list, and runs them so', async () => {
    const db = await jobsDb()
    const done: number[] = []
    const job = defineJob({ name: 'ordered-many', ordered: true, payload: z.object({ index: z.number() }), run: ({ index }) => { done.push(index) } })
    await start(db, [job], { work: false })
    const ids = await db.transaction().execute((trx) => job.enqueueMany(trx, many.map((index) => ({ payload: { index }, options: { group: 'g' } }))))
    const { rows } = await sql<{ id: string; index: number }>`select id, (data->>'index')::int as index from jobs.job where name = 'ordered-many' and singleton_key = 'g' order by id`.execute(db)
    expect(rows.map((job) => job.index)).toEqual(many)
    expect(rows.map((job) => job.id)).toEqual(ids)
    await stop()
    await start(db, [job])
    await until(() => expect(done.slice(0, 5)).toEqual([0, 1, 2, 3, 4]))
  })
})

describe.skipIf(!ready)('failures', () => {
  it('keeps a job as failed with its last error once its attempts run out', async () => {
    const db = await jobsDb()
    let tries = 0
    const job = defineJob({ name: 'broken', maxAttempts: 2, retryDelay: '1s', run: () => { tries += 1; throw new Error(`try ${tries}`) } })
    await start(db, [job])
    const id = await job.enqueue(db)
    await until(async () => expect(await row(db, id)).toMatchObject({ state: 'failed', retry_count: 1, output: { message: 'try 2' } }), 8_000)
    expect(tries).toBe(2)
  })

  it('fails a job for good on a FatalJobError', async () => {
    const db = await jobsDb()
    const run = vi.fn(() => { throw new FatalJobError('410 Gone') })
    const job = defineJob({ name: 'deliver', maxAttempts: 5, run })
    await start(db, [job])
    const id = await job.enqueue(db)
    await until(async () => expect(await row(db, id)).toMatchObject({ state: 'failed', retry_count: 0, output: { message: '410 Gone' } }))
    expect(run).toHaveBeenCalledTimes(1)
  })
})

describe.skipIf(!ready)('order', () => {
  it('runs higher priorities first', async () => {
    const db = await jobsDb()
    const order: string[] = []
    const job = defineJob({ name: 'ranked', payload: z.object({ label: z.string() }), run: ({ label }) => { order.push(label) } })
    await start(db, [job], { work: false })
    await job.enqueue(db, { label: 'low' }, { priority: -1 })
    await job.enqueue(db, { label: 'normal' })
    await job.enqueue(db, { label: 'urgent' }, { priority: 10 })
    await job.enqueue(db, { label: 'normal too' })
    await stop()
    await start(db, [job])
    await until(() => expect(order).toEqual(['urgent', 'normal', 'normal too', 'low']))
  })

  it('holds a group back behind a job that is retrying', async () => {
    const db = await jobsDb()
    const done: number[] = []
    const job = defineJob({
      name: 'ordered',
      ordered: true,
      retryDelay: '1s',
      payload: z.object({ index: z.number() }),
      run: ({ index }, { job }) => {
        if (index === 0 && job.attempt === 1) throw new Error('not yet')
        done.push(index)
      },
    })
    await start(db, [job])
    await job.enqueue(db, { index: 0 }, { group: 'g' })
    await job.enqueue(db, { index: 1 }, { group: 'g' })
    await until(() => expect(done).toEqual([0, 1]), 8_000)
  })
})

describe.skipIf(!ready)('the runtime', () => {
  it('fails a job still running when the grace period ends, to be retried', async () => {
    const db = await jobsDb()
    let started = false
    const job = defineJob({ name: 'stuck', run: async (_, { signal }) => {
      started = true
      await new Promise((resolve) => signal.addEventListener('abort', resolve))
    } })
    await start(db, [job], { shutdownSeconds: 1 })
    const id = await job.enqueue(db)
    await until(() => expect(started).toBe(true))
    await stop()
    expect(await row(db, id)).toMatchObject({ state: 'retry', output: { value: 'pg-boss shut down while active' } })
  })

  it('takes a reloaded definition for the next job, and new and removed jobs', async () => {
    const db = await jobsDb()
    const seen: string[] = []
    const first = defineJob({ name: 'reloaded', run: () => { seen.push('old') } })
    await start(db, [first])
    const second = defineJob({ name: 'reloaded', run: () => { seen.push('new') } })
    const added = defineJob({ name: 'added', run: () => { seen.push('added') } })
    await runtime!.update([second, added])
    await second.enqueue(db)
    await added.enqueue(db)
    await until(() => expect(seen.sort()).toEqual(['added', 'new']))
    await runtime!.update([added])
    await expect(second.enqueue(db)).rejects.toThrow('is not among the app\'s jobs')
  })

  it("draws a reloaded app's documents", async () => {
    const db = await jobsDb()
    const drawn: string[] = []
    const documents = (name: string) => () => ({ render: async () => ({ bytes: new Uint8Array(), type: 'application/pdf', filename: name }) })
    const job = defineJob({ name: 'draws', run: async (_, context) => { drawn.push((await context.documents.render('invoices', 1, 'pdf')).filename) } })
    await start(db, [job], { documents: documents('old') })
    await runtime!.update([job], undefined, documents('new'))
    await job.enqueue(db)
    await until(() => expect(drawn).toEqual(['new']))
  })

  it('draws the documents of its own version in a job that starts while the app reloads', async () => {
    const db = await jobsDb()
    const drawn: string[] = []
    const documents = (name: string) => () => ({ render: async () => ({ bytes: new Uint8Array(), type: 'application/pdf', filename: name }) })
    const version = (name: string) => defineJob({ name: 'draws', run: async (_, context) => { drawn.push(`${name} ${(await context.documents.render('invoices', 1, 'pdf')).filename}`) } })
    const job = version('old')
    await start(db, [job], { documents: documents('old') })
    // The reload waits on the queue of an added job while the running version takes one more
    const createQueue = PgBoss.prototype.createQueue
    vi.spyOn(PgBoss.prototype, 'createQueue').mockImplementation(async function (this: PgBoss, ...queue) {
      await job.enqueue(db)
      await until(() => expect(drawn).toHaveLength(1))
      return createQueue.apply(this, queue)
    })
    await runtime!.update([version('new'), defineJob({ name: 'added', run: () => {} })], undefined, documents('new'))
    await job.enqueue(db)
    await until(() => expect(drawn).toEqual(['old old', 'new new']))
  })

  it('refuses a job that changed between ordered and unordered', async () => {
    const db = await jobsDb()
    await start(db, [defineJob({ name: 'switched', run: () => {} })])
    await stop()
    await expect(start(db, [defineJob({ name: 'switched', ordered: true, run: () => {} })])).rejects.toThrow(
      'Job "switched" became ordered, but its queue keeps the old order',
    )
    runtime = undefined
  })

  it('leaves no try to set its jobs up behind when it fails to start while the database refuses writes', async () => {
    const db = await jobsDb()
    await start(db, [defineJob({ name: 'first', run: () => {} })])
    const queue = async () => (await sql`select name from jobs.queue where name = 'second'`.execute(db)).rows[0]
    await sql`create function public.write_freeze() returns trigger language plpgsql as $$
      begin raise exception 'the app is read-only while it is being updated' using errcode = 'read_only_sql_transaction'; end $$`.execute(db)
    await sql`create trigger write_freeze before insert or update or delete on jobs.queue for each statement execute function public.write_freeze()`.execute(db)
    const errors: unknown[] = []
    // A second runtime in the process, refused once its first try at the setup was.
    await expect(startJobs({ db, jobs: [defineJob({ name: 'second', run: () => {} })], pollSeconds: 0.5, onError: (error) => errors.push(error) }))
      .rejects.toThrow('Jobs are already running in this process')
    await sql`drop trigger write_freeze on jobs.queue`.execute(db)
    await new Promise((resolve) => setTimeout(resolve, 6_000))
    expect(await queue()).toBeUndefined()
    expect(errors).toEqual([])
  })

  it('updates the queue when retry settings change, in a process that runs the jobs', async () => {
    const db = await jobsDb()
    const queue = async () => (await sql<{ retry_limit: number; expire_seconds: number }>`select retry_limit, expire_seconds from jobs.queue where name = 'tuned'`.execute(db)).rows[0]
    await start(db, [defineJob({ name: 'tuned', run: () => {} })])
    await stop()
    const before = await queue()
    await start(db, [defineJob({ name: 'tuned', maxAttempts: 3, timeout: '1 minute', run: () => {} })], { work: false })
    await stop()
    expect(await queue()).toEqual(before)
    await start(db, [defineJob({ name: 'tuned', maxAttempts: 3, timeout: '1 minute', run: () => {} })])
    expect(await queue()).toEqual({ retry_limit: 2, expire_seconds: 60 })
  })

  it('makes no queue as a process that only enqueues starts, but at its first enqueue, with the settings of the job', async () => {
    const db = await jobsDb()
    const queue = async () => (await sql<{ retry_limit: number }>`select retry_limit from jobs.queue where name = 'later'`.execute(db)).rows[0]
    const job = defineJob({ name: 'later', maxAttempts: 4, run: () => {} })
    await start(db, [job], { work: false })
    expect(await queue()).toBeUndefined()
    expect(await job.enqueueMany(db, [])).toEqual([])
    expect(await queue()).toBeUndefined()
    const id = await job.enqueue(db)
    expect(await queue()).toEqual({ retry_limit: 3 })
    expect(await row(db, id)).toMatchObject({ state: 'created', retry_count: 0 })
    expect(await job.enqueueMany(db, [{}, {}])).toHaveLength(2)
  })

  it("makes the missing queue on the caller's connection alone, in its transaction, which a rollback leaves unmade", async () => {
    const database = await openPostgresDatabase('jobs')
    // The pool's one connection, which the caller's transaction holds.
    const db = new Kysely<any>({ dialect: new PostgresDialect({ pool: database.pool({ max: 1 }) }) })
    const queue = async () => (await sql<{ retry_limit: number }>`select retry_limit from jobs.queue where name = 'held'`.execute(db)).rows[0]
    const job = defineJob({ name: 'held', maxAttempts: 4, payload: z.object({ v: z.number() }), run: () => {} })
    await start(db, [job], { work: false })
    await expect(db.transaction().execute(async (trx) => {
      await job.enqueue(trx, { v: 1 })
      throw new Error('rolled back')
    })).rejects.toThrow('rolled back')
    expect(await queue()).toBeUndefined()

    const first = await db.transaction().execute((trx) => job.enqueue(trx, { v: 2 }, { key: 'k' }))
    expect(await queue()).toEqual({ retry_limit: 3 })
    expect(await job.enqueue(db, { v: 3 }, { key: 'k' })).toBe(first)
    expect(await db.transaction().execute((trx) => job.enqueue(trx, { v: 4 }, { key: 'k', mode: 'replace', priority: 5 }))).toBe(first)
    expect(await row(db, first)).toMatchObject({ data: { v: 4 }, priority: 5, singleton_key: 'k' })
    expect(await db.transaction().execute((trx) => job.enqueueMany(trx, [{ payload: { v: 5 } }, { payload: { v: 6 }, options: { key: 'k' } }]))).toEqual([expect.any(String), first])
  })

  it("enqueues an ordered job's group into a queue it found missing, ordered", async () => {
    const db = await jobsDb()
    const job = defineJob({ name: 'in-order', ordered: true, run: () => {} })
    await start(db, [job], { work: false })
    const ids = await job.enqueueMany(db, [{ options: { group: 'g' } }, { options: { group: 'g' } }])
    expect((await sql<{ policy: string }>`select policy from jobs.queue where name = 'in-order'`.execute(db)).rows[0]).toEqual({ policy: 'key_strict_fifo' })
    expect([...ids].sort()).toEqual(ids)
    expect((await row(db, ids[0]!))!.singleton_key).toBe('g')
  })
})

describe.skipIf(!ready)('organizations', () => {
  const scope = { tables: [{ table: 'member', column: 'organization_id' }] }

  const withMembers = async () => {
    const db = await jobsDb()
    await sql`create table member (organization_id text not null, name text not null)`.execute(db)
    await sql`insert into member values ('org_a', 'Anna'), ('org_b', 'Bram')`.execute(db)
    return db
  }

  it("runs a job enqueued from a scoped db in that db's organization, whatever its payload says", async () => {
    const db = await withMembers()
    const seen: unknown[] = []
    const job = defineJob<unknown>({ name: 'list-members', run: async (payload, context) => { seen.push({ payload, names: (await context.db.selectFrom('member').select('name').execute()).map((one) => one.name) }) } })
    await start(db, [job], { scope })
    const scoped = scopedDb(db, scope, 'org_a')
    await job.enqueue(scoped, { organization: 'org_b', '~organization': 'org_b' })
    await until(() => expect(seen).toEqual([{ payload: { organization: 'org_b', '~organization': 'org_b' }, names: ['Anna'] }]))
    await job.enqueueMany(scoped, [{ payload: { n: 1 } }, { payload: { n: 2 }, options: { key: 'k' } }])
    await until(() => expect(seen).toHaveLength(3))
    expect(seen.slice(1)).toEqual(expect.arrayContaining([{ payload: { n: 1 }, names: ['Anna'] }, { payload: { n: 2 }, names: ['Anna'] }]))
  })

  it("runs a keyed job enqueued from a scoped db in that db's organization, and one from SQL in none, whatever its payload says", async () => {
    const db = await withMembers()
    const seen: unknown[] = []
    const job = defineJob<unknown>({ name: 'list-members', run: async (payload, context) => { seen.push({ payload, names: (await context.db.selectFrom('member').select('name').execute()).map((one) => one.name) }) } })
    await start(db, [job], { scope })
    const scoped = scopedDb(db, scope, 'org_a')
    await job.enqueue(scoped, { '~organization': 'org_b' }, { key: 'one' })
    await job.enqueueMany(scoped, [{ payload: { '~organization': 'org_b', n: 2 }, options: { key: 'two' } }])
    await job.enqueue(scoped.unscoped('test'), { n: 3 }, { key: 'three' })
    await sql`select jobs.enqueue('list-members', '{"~organization":"org_b","payload":4}')`.execute(db)
    await until(() => expect(seen).toHaveLength(4))
    expect(seen).toEqual(expect.arrayContaining([
      { payload: { '~organization': 'org_b' }, names: ['Anna'] },
      { payload: { '~organization': 'org_b', n: 2 }, names: ['Anna'] },
      { payload: { n: 3 }, names: [] },
      { payload: { '~organization': 'org_b', payload: 4 }, names: [] },
    ]))
  })

  it('runs a job enqueued from an unscoped or plain db in no organization', async () => {
    const db = await withMembers()
    const seen: string[][] = []
    const job = defineJob({ name: 'list-members', run: async (_, context) => { seen.push((await context.db.selectFrom('member').select('name').execute()).map((one) => one.name)) } })
    await start(db, [job], { scope })
    await job.enqueue(scopedDb(db, scope, 'org_a').unscoped('test'))
    await job.enqueue(db)
    await until(() => expect(seen).toEqual([[], []]))
  })

  it('lists a failed job with its payload alone', async () => {
    const db = await withMembers()
    const job = defineJob<{ invoiceId: number }>({ name: 'deliver', run: () => { throw new FatalJobError('410 Gone') } })
    await start(db, [job], { scope })
    const id = await job.enqueue(scopedDb(db, scope, 'org_a'), { invoiceId: 1 })
    await until(async () => expect((await sql<{ payload: unknown }>`select payload from jobs.failed where id = ${id}`.execute(db)).rows).toEqual([{ payload: { invoiceId: 1 } }]))
  })
})
