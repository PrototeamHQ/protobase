import { Kysely, sql } from 'kysely'
import { describe, expect, it, vi } from 'vitest'
import { appDialect } from '../src/app-dialect'
import { clearCurrentJobs } from '../src/jobs/current'
import { retireSchedules } from '../src/jobs/retire-schedules'
import { defineJob } from '../src/jobs/define-job'
import type { JobDefinition } from '../src/jobs/job-types'
import { startJobs, type JobsRuntime } from '../src/jobs/runtime'
import { storedSchedules } from '../src/jobs/stored-schedules'
import { openPostgresDatabase, postgresTemplateReady } from '../../../test-support/postgres-database'

// Workers poll on real timers, every half second here, and the schedules fire every two seconds.
vi.setConfig({ testTimeout: 60_000 })

const ready = await postgresTemplateReady('jobs')

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe.skipIf(!ready)('a recurring job while several versions of an app serve one database', () => {
  it('runs once per time on the newest version\'s schedule, and stops once the newest version drops it', async () => {
    const store = await openPostgresDatabase('jobs')
    const errors: unknown[] = []
    const ran: string[] = []
    const instances: JobsRuntime[] = []
    // An instance of its own, as a process of its own would be: its own pool, and not the process's one runtime.
    const serve = async (jobs: JobDefinition[], builtAt: number) => {
      const runtime = await startJobs({ db: new Kysely<any>({ dialect: appDialect(store.pool({ max: 5 })) }), jobs, builtAt, pollSeconds: 0.5, onError: (error) => errors.push(error) })
      clearCurrentJobs(runtime)
      instances.push(runtime)
    }
    const tick = (schedule: string) => defineJob({ name: 'tick', schedule, run: (_, { job }) => void ran.push(job.id) })
    const other = defineJob({ name: 'other', run: () => {} })
    const runs = async (ids: string[]) =>
      (await sql<{ id: string; start_after: Date }>`select id, start_after from jobs.job where id = any(${ids}::uuid[]) order by start_after`.execute(store.db)).rows
    const waiting = async () =>
      (await sql<{ start_after: Date }>`select start_after from jobs.job where name = 'tick' and state < 'active'`.execute(store.db)).rows.map((run) => run.start_after)

    try {
      // The old version runs on odd seconds.
      await serve([tick('1-59/2 * * * * *')], 1)
      await vi.waitFor(() => expect(ran.length).toBeGreaterThan(0), { timeout: 10_000, interval: 50 })

      // The new version moves it to even seconds; then an even older version without the job starts too, while the
      // old one keeps serving and taking runs.
      await serve([tick('*/2 * * * * *')], 2)
      await serve([other], 0)
      const switched = Date.now()
      await sleep(9_000)
      const after = (await runs(ran)).filter((run) => run.start_after.getTime() > switched)
      expect(after.length).toBeGreaterThanOrEqual(3)
      expect(after.map((run) => run.start_after.getUTCSeconds() % 2)).toEqual(after.map(() => 0))
      expect(new Set(after.map((run) => run.id)).size).toBe(after.length)
      expect(ran.length).toBe(new Set(ran).size)
      // The worker can claim the due run just before it enqueues the next one.
      const next = await vi.waitFor(async () => {
        const found = await waiting()
        expect(found.length).toBeGreaterThan(0)
        return found
      }, { timeout: 10_000, interval: 50 })
      expect(next.map((at) => at.getUTCSeconds() % 2)).toEqual([0])

      // A newer version without the job ends it, though the versions that have it still serve.
      await serve([other], 3)
      expect(await waiting()).toEqual([])
      const ended = ran.length
      await sleep(4_000)
      expect(ran.length).toBeLessThanOrEqual(ended + 1)
      expect(await waiting()).toEqual([])

      // An old instance that starts again, as a restart or a scale-up during the deploy would, does not bring it back.
      await serve([tick('1-59/2 * * * * *')], 1)
      expect(await waiting()).toEqual([])
    } finally {
      for (const runtime of instances) await runtime.stop()
    }
    expect(errors).toEqual([])
  })

  it('takes no schedule from a process that only enqueues, and ends it with a newer version without jobs', async () => {
    const store = await openPostgresDatabase('jobs')
    const db = new Kysely<any>({ dialect: appDialect(store.pool({ max: 5 })) })
    const errors: unknown[] = []
    const tick = (schedule: string) => defineJob({ name: 'tick', schedule, run: () => {} })
    const waiting = async () =>
      (await sql<{ start_after: Date }>`select start_after from jobs.job where name = 'tick' and state < 'active'`.execute(db)).rows.map((run) => run.start_after)
    // Far from the next run, so the runs stay waiting while the test looks at them.
    const now = () => new Date('2030-01-07T06:00:00Z')
    const instance = async (jobs: JobDefinition[], builtAt: number, work: boolean) => {
      const runtime = await startJobs({ db, jobs, builtAt, work, now, onError: (error) => errors.push(error) })
      clearCurrentJobs(runtime)
      await runtime.stop()
    }

    await instance([tick('0 7 * * *')], 1, true)
    await instance([tick('0 8 * * *')], 2, false)
    expect(await waiting()).toEqual([new Date('2030-01-07T07:00:00Z')])
    await instance([tick('0 8 * * *')], 2, true)
    expect(await waiting()).toEqual([new Date('2030-01-07T08:00:00Z')])

    await retireSchedules(db, 3)
    expect(await waiting()).toEqual([])
    await instance([tick('0 7 * * *')], 1, true)
    expect(await waiting()).toEqual([])
    expect(errors).toEqual([])
  })

  it('keeps the next run of a schedule a newer version restores while an older one removes it', async () => {
    const store = await openPostgresDatabase('jobs')
    const db = new Kysely<any>({ dialect: appDialect(store.pool({ max: 5 })) })
    const errors: unknown[] = []
    const tick = defineJob({ name: 'tick', schedule: '0 7 * * *', run: () => {} })
    const waiting = async () =>
      (await sql<{ start_after: Date }>`select start_after from jobs.job where name = 'tick' and state < 'active'`.execute(db)).rows.map((run) => run.start_after)
    const lockWaits = async () =>
      (await sql<{ n: number }>`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`.execute(store.db)).rows[0]!.n
    const now = () => new Date('2030-01-07T06:00:00Z')
    const instance = async (builtAt: number) => {
      const runtime = await startJobs({ db, jobs: [tick], builtAt, now, onError: (error) => errors.push(error) })
      clearCurrentJobs(runtime)
      await runtime.stop()
    }
    await instance(1)
    expect(await waiting()).toEqual([new Date('2030-01-07T07:00:00Z')])

    // The older version's cleanup of the removed schedule's runs takes its snapshot, then waits on the next run's row,
    // which another session holds, while the newer version restores the schedule and finds that run already waiting.
    const holder = await store.pool({ max: 1 }).connect()
    const started: Promise<unknown>[] = []
    try {
      await holder.query('begin')
      await holder.query(`select id from jobs.job where name = 'tick' for update`)
      started.push(retireSchedules(db, 1))
      await vi.waitFor(async () => expect(await lockWaits()).toBe(1), { timeout: 10_000, interval: 50 })
      let restored = false
      started.push(instance(2).then(() => { restored = true }))
      await vi.waitFor(async () => expect(restored || (await lockWaits()) === 2).toBe(true), { timeout: 10_000, interval: 50 })
    } finally {
      await holder.query('rollback')
      holder.release()
      await Promise.all(started)
    }

    expect(await waiting()).toEqual([new Date('2030-01-07T07:00:00Z')])
    expect(errors).toEqual([])
  })

  it('keeps a stale run that another version started or retries meanwhile', async () => {
    const store = await openPostgresDatabase('jobs')
    const db = new Kysely<any>({ dialect: appDialect(store.pool({ max: 5 })) })
    const tick = defineJob({ name: 'tick', schedule: '0 7 * * *', run: () => {} })
    const now = () => new Date('2030-01-07T06:00:00Z')
    const errors: unknown[] = []
    const runtime = await startJobs({ db, jobs: [tick], builtAt: 1, now, onError: (error) => errors.push(error) })
    clearCurrentJobs(runtime)
    await runtime.stop()
    const [run] = (await sql<{ id: string }>`select id from jobs.job where name = 'tick'`.execute(db)).rows
    const held = { cron: '0 7 * * *', timezone: 'UTC' }
    const state = async () => (await sql<{ state: string }>`select state from jobs.job where id = ${run!.id}`.execute(db)).rows[0]?.state

    // A sync that found the run stale under another schedule deletes it only while it still waits for its first try.
    await sql`update jobs.job set state = 'active', started_on = now() where id = ${run!.id}`.execute(db)
    await storedSchedules(db).dropRuns('tick', [run!.id], held)
    expect(await state()).toBe('active')
    await sql`update jobs.job set state = 'retry', retry_count = 1 where id = ${run!.id}`.execute(db)
    await storedSchedules(db).dropRuns('tick', [run!.id], held)
    expect(await state()).toBe('retry')
    await sql`update jobs.job set state = 'created', retry_count = 0, started_on = null where id = ${run!.id}`.execute(db)
    await storedSchedules(db).dropRuns('tick', [run!.id], held)
    expect(await state()).toBeUndefined()
    expect(errors).toEqual([])
  })

  it('runs a failed run again on its retry, which falls on none of the schedule\'s times', async () => {
    const store = await openPostgresDatabase('jobs')
    const errors: unknown[] = []
    const tries: Array<{ id: string; attempt: number }> = []
    const tick = defineJob({ name: 'tick', schedule: '*/10 * * * * *', retryDelay: '1s', run: (_, { job }) => {
      tries.push({ id: job.id, attempt: job.attempt })
      if (job.attempt === 1) throw new Error('not yet')
    } })
    const runtime = await startJobs({ db: new Kysely<any>({ dialect: appDialect(store.pool({ max: 5 })) }), jobs: [tick], builtAt: 1, pollSeconds: 0.5, onError: (error) => errors.push(error) })
    clearCurrentJobs(runtime)
    try {
      await vi.waitFor(() => expect(tries.map(({ attempt }) => attempt)).toEqual([1, 2]), { timeout: 20_000, interval: 50 })
      expect(tries[1]!.id).toBe(tries[0]!.id)
      // The next run waits, whichever try enqueued it.
      const next = await sql<{ n: number }>`select count(*)::int as n from jobs.job where name = 'tick' and state = 'created' and id <> ${tries[0]!.id}`.execute(store.db)
      expect(next.rows[0]!.n).toBe(1)
    } finally {
      await runtime.stop()
    }
    expect(errors).toEqual([])
  })
})
