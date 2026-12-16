import { randomUUID } from 'node:crypto'
import { sql } from 'kysely'
import { PgBoss, type Db as BossDb } from 'pg-boss'
import { scopedDb, type Db, type Organization, type ScopedTables } from '@protobase/query'
import { runInBackground } from '../background-work'
import { afterCommit } from '../commit-hooks'
import type { FieldDecrypter } from '../encryption/decrypt-field-types'
import { platformMailer } from '../mail/platform-mailer'
import type { Mailer } from '../mail/smtp-mailer'
import { appBulkMailer } from '../mail/unsubscribe/bulk-mailer'
import type { UnsubscribeLinks } from '../mail/unsubscribe/unsubscribe-links'
import { pushJobName } from '../notifications/push-job-name'
import { sendNotification } from '../notifications/send-notification'
import { noOrganizationTables } from '../organization-scope/organization-tables'
import { busyDatabase } from './busy-database'
import { clearCurrentJobs, setCurrentJobs, type JobsEnqueuer } from './current'
import { jobsDatabase } from './database'
import { jobData, organizationOf } from './job-data'
import type { EnqueuedJob, EnqueueOptions, JobDefinition } from './job-types'
import { lanesToWake } from './lanes-to-wake'
import { enqueueInNewQueue, replaceInNewQueue, type NewQueueJob } from './new-queue'
import { queueOptions, queueSettingsDiffer, sendOptions, workOptions } from './options'
import { checkPayloadSize } from './payload-size'
import { runJob, validatePayload, type JobServices } from './run-job'
import { scheduleKey } from './schedule'
import { createSchedules } from './schedules'
import { jobsSchema } from './schema'
import { refusesWrites, writeWhenAllowed } from './writes-refused'

export type StartJobsOptions = {
  db: Db
  /**
   * The tables whose rows belong to one organization, `createAdmin(...).organizationScope`: a job's `db` sees the rows
   * of the organization it was enqueued in, and none in a job enqueued in none. Default none, for an app without organizations.
   */
  scope?: ScopedTables
  jobs: JobDefinition[]
  /** Runs the jobs in this process; `false` only enqueues them, for a process whose jobs another one runs. Default true. */
  work?: boolean
  /**
   * Seconds between a worker's checks for due jobs. An enqueue wakes this process's worker at once, or after its
   * transaction commits, on the app's database driver (`appDialect`). Default 2.
   */
  pollSeconds?: number
  /** Seconds running jobs get to finish when the jobs stop, before they are failed and retried later. Default 30. */
  shutdownSeconds?: number
  /** Gets every error the workers and the queue maintenance meet outside a job's own `run`. */
  onError: (error: unknown) => void
  /** The time recurring jobs are scheduled from; tests pass their own. */
  now?: () => Date
  /**
   * When the app's bundle was built (ms), its version: while several versions serve one database, recurring jobs run on
   * the schedules of the newest. Default the time the jobs take their definitions, for an app built at start.
   */
  builtAt?: number
  /**
   * What jobs send mail with (`context.mail`): by default the platform's SMTP server from `PROTOBASE_SMTP_URL` and
   * `PROTOBASE_MAIL_FROM`, when set; `false` turns mail off whatever the environment says.
   */
  mailer?: Mailer | false
  /**
   * The links of the app's one-click unsubscribe (`admin.unsubscribe`, with `unsubscribe: true`): bulk mail through
   * `context.mail` carries the recipient's own and skips whoever unsubscribed from its topic. Without them it refuses bulk mail.
   */
  unsubscribe?: UnsubscribeLinks
  /** The app's read of encrypted fields (`createAdmin(...).decryptField`), which each job's context binds to the job. */
  decryptField?: FieldDecrypter
  /** The app's documents as a caller (`createAdmin(...).documents`), which each job's context draws as the job's roles. */
  documents?: JobServices['documents']
}

/** What a drain left: whether no job is due or running any more, how many are, and when the next one is due. */
export type DrainResult = { drained: boolean; remaining: number; nextDue: Date | null }

export type JobsRuntime = JobsEnqueuer & {
  /** Whether this process runs the jobs, or only enqueues them. */
  readonly works: boolean
  /** Takes the project's jobs again, as `protobase dev` does when their files change, with the rebuilt app's `decryptField`. */
  update(jobs: JobDefinition[], decryptField?: FieldDecrypter, documents?: JobServices['documents']): Promise<void>
  /**
   * Runs the jobs that are due until none is due or running, or `seconds` have passed: for a host that wakes a sleeping
   * app to run its jobs. Needs this process to run jobs.
   */
  drain(seconds: number): Promise<DrainResult>
  /** When the next job is due, or `null` when none waits (`jobs.next_due()`). */
  nextDue(): Promise<Date | null>
  /** Stops taking jobs, lets running ones finish within `shutdownSeconds`, then fails and releases the rest. */
  stop(): Promise<void>
}

// pg-boss with what a Protobase host needs off: it never creates or migrates its schema (the project's migrations do),
// keeps no instance registry, runs no scheduler (Protobase's own recurring jobs do), rebuilds no index and takes no
// session state, so it works through a pooler in transaction mode. LISTEN/NOTIFY stays off for the same reason.
/** A `jsonb` parameter of `jobs.enqueue`: the value as JSON, or SQL null for none. */
const asJson = (value: unknown) => (value === undefined || value === null ? null : JSON.stringify(value))

const createBoss = (db: BossDb, work: boolean) =>
  new PgBoss({
    db,
    schema: jobsSchema,
    migrate: false,
    createSchema: false,
    schedule: false,
    supervise: work,
    registerInstance: false,
    reindex: false,
    monitorVacuum: false,
    useListenNotify: false,
  })

/**
 * Starts the app's jobs in this process: their queues, a worker per job unless `work` is false, and the maintenance
 * that retries jobs whose worker died. It reads the jobs schema, never changes it: the startup checks the
 * record of migrations for it first (`checkMigrationRecord`). It starts while the database refuses writes, as it does
 * while an update holds them: with `work` false it writes nothing at start, and with `work` it only enqueues until its
 * queues, schedules and workers can be set up, which it tries again every few seconds. Enqueueing through `defineJob(...).enqueue` reaches the runtime started here.
 */
export const startJobs = async ({ db, scope = noOrganizationTables, jobs, work = true, pollSeconds = 2, shutdownSeconds = 30, onError, now = () => new Date(), builtAt, mailer, unsubscribe, decryptField, documents }: StartJobsOptions): Promise<JobsRuntime> => {
  const base = mailer === undefined ? platformMailer() : mailer || undefined
  const mail = base && appBulkMailer(base, db, unsubscribe)
  let decrypter = decryptField
  let documenter = documents
  const database = busyDatabase(jobsDatabase(db))
  const boss = createBoss(database.db, work)
  // Whether this process runs the jobs now, or is trying to: one that runs them only enqueues while the database
  // refuses the writes that set them up.
  let working = false
  // Whether those writes passed. Until then its maintenance meets the same refusal, which the setup's tries stand for.
  let setUp = false
  boss.on('error', (error: unknown) => {
    if (work && !setUp && refusesWrites(error)) return
    onError(error)
  })
  await boss.start()
  const schedules = createSchedules(boss, db, now, () => builtAt ?? now().getTime())
  // A job works in the organization it was enqueued in, if any.
  const jobDb = (organization: Organization) => scopedDb(db, scope, organization)

  const definitions = new Map<string, JobDefinition>()
  const workers = new Map<string, { id: string; concurrency: number }>()

  // The queues a process that only enqueues found missing: it writes nothing at start, as it may start while the
  // database refuses writes, so each enqueue of one makes it in the caller's transaction (new-queue.ts).
  const unmade = new Set<string>()

  // A process that only enqueues reads the queue and leaves its settings to the processes that run the jobs.
  const ensureQueue = async (definition: JobDefinition) => {
    const wanted = queueOptions(definition.options)
    const queue = await boss.getQueue(definition.name)
    if (!queue && !working) {
      unmade.add(definition.name)
      return
    }
    if (!queue) return boss.createQueue(definition.name, wanted)
    if (queue.policy !== wanted.policy) {
      throw new Error(
        `Job "${definition.name}" ${definition.options.ordered ? 'became' : 'is no longer'} ordered, but its queue keeps the old order. Let its jobs finish or delete them, drop the queue with \`select ${jobsSchema}.delete_queue('${definition.name}')\`, then start again.`,
      )
    }
    if (working && queueSettingsDiffer(wanted, queue)) {
      const { policy, ...settings } = wanted
      await boss.updateQueue(definition.name, settings)
    }
  }

  const startWorker = async (definition: JobDefinition) => {
    const concurrency = definition.options.concurrency ?? 1
    const running = workers.get(definition.name)
    if (running?.concurrency === concurrency) return
    if (running) await boss.offWork(definition.name)
    const id = await boss.work(
      definition.name,
      workOptions(concurrency, pollSeconds),
      // The definition as it is now, so a dev server's reloaded `run` takes the next job.
      // As background work, so jobs that hold the database for long leave a connection to page requests, with the long
      // queries the job asked for.
      async ([job]) => {
        // A lane that found a job fetches again at once when it ends, until a fetch comes back empty, so a backlog drains
        // as fast as its jobs run rather than one job per poll. pg-boss names no lane to its handler, so every busy lane
        // of the worker is woken: each of them found a job too.
        for (const lane of lanes(definition.name)) if (lane.count > 0) boss.notifyWorker(lane.id)
        const current = definitions.get(definition.name) ?? definition
        const documents = documenter
        return runInBackground(async () => {
          // A recurring run left from a schedule that no longer holds completes without running. Only its first try is
          // checked: a retry waits for its retry time, which is none of the schedule's, and only makes sure a next run waits.
          if (job!.singletonKey === scheduleKey && job!.retryCount > 0) await schedules.follow(current.name)
          if (job!.singletonKey === scheduleKey && job!.retryCount === 0 && !(await schedules.start(current.name, job!.startAfter))) return [{ id: job!.id, status: 'completed' as const }]
          // A job may send notifications when the app's jobs deliver them.
          return [await runJob(current, job!, jobDb, { mail, ...(decrypter && { decryptField: decrypter }), ...(documents && { documents }), ...(definitions.has(pushJobName) && { sendNotification }) })]
        }, { longQueries: current.options.longQueries })
      },
    )
    workers.set(definition.name, { id, concurrency })
  }

  // A job for new-queue.ts: an ordered job's group is pg-boss's key.
  const newQueueJob = (definition: JobDefinition, payload: unknown, options: EnqueueOptions): NewQueueJob => {
    const { singletonKey, ...send } = sendOptions(definition.options, options)
    if (singletonKey === undefined) return { payload, ...send }
    return { payload, ...send, ...(definition.options.ordered ? { group: singletonKey } : { key: singletonKey }) }
  }

  const update = async (next: JobDefinition[], nextDecrypter?: FieldDecrypter, nextDocuments?: JobServices['documents']) => {
    if (nextDecrypter) decrypter = nextDecrypter
    unmade.clear()
    for (const definition of next) await ensureQueue(definition)
    for (const name of definitions.keys()) {
      if (next.some((definition) => definition.name === name)) continue
      definitions.delete(name)
      if (workers.delete(name)) await boss.offWork(name)
    }
    for (const definition of next) definitions.set(definition.name, definition)
    // With the definitions, so no job draws the documents of another version than its own
    if (nextDocuments) documenter = nextDocuments
    // A process that only enqueues writes no schedules, as it may serve with a role that changes nothing: the processes
    // of its version that run the jobs store them. The writes come before the workers, so a refused one leaves none.
    if (!working) return
    await schedules.sync(next)
    for (const definition of next) await startWorker(definition)
  }

  // The jobs as last taken, which a try to run them takes.
  let wanted = jobs
  // Runs the jobs: their queues made and set, their schedules stored and their workers started. While the database
  // refuses those writes it takes them as a process that only enqueues does, and the refusal goes to the caller.
  const takeWork = async () => {
    working = true
    await update(wanted).catch(async (error: unknown) => {
      working = false
      if (refusesWrites(error)) await update(wanted)
      throw error
    })
    setUp = true
  }

  const enqueue = async (definition: JobDefinition, target: Db, payload: unknown, options: EnqueueOptions = {}) => {
    const { name } = definition
    if (!definitions.has(name)) throw new Error(`Job "${name}" is not among the app's jobs; export it from the module protobase.config.ts passes as \`jobs\``)
    const checked = await validatePayload(definition, payload)
    if ('invalid' in checked) throw new Error(checked.invalid)
    const organization = organizationOf(target)
    const data = jobData(checked.value, organization)
    checkPayloadSize(name, data)
    if (unmade.has(name)) {
      const job = newQueueJob(definition, checked.value, options)
      const queue = queueOptions(definition.options)
      const id = options.mode === 'replace' ? await replaceInNewQueue(target, name, queue, { ...job, key: options.key!, data }, organization) : (await enqueueInNewQueue(target, name, queue, [job], organization))[0]!
      await wakeWhenVisible(target, name, 1)
      return id
    }
    // pg-boss runs a group's jobs by their transaction's start, then by id: an ordered job takes its id from the
    // database's uuidv7(), which rises within a session, so the jobs one transaction enqueues run in that order, those
    // of jobs.enqueue() among them.
    const orderedId = definition.options.ordered ? (await sql<{ id: string }>`select uuidv7() as id`.execute(target)).rows[0]!.id : undefined
    const send = { ...sendOptions(definition.options, options), ...(orderedId !== undefined && { id: orderedId }), db: jobsDatabase(target) }
    // With a key: the waiting job, kept (dedupe) or given this payload (replace), or a new one. Both insert under
    // pg-boss's index of waiting keys, so two enqueues racing for one key end with one job. A dedupe inserts with
    // `jobs.enqueue`, which skips a job another enqueue put there meanwhile, never pg-boss's upsert, which would move
    // that job, such as a replace's that runs now, to this enqueue's later time.
    const keyed = async (key: string) => {
      if (options.mode === 'replace') return (await boss.upsert(name, data as object, send)).jobs[0]
      const runAt = send.startAfter === undefined ? sql`null` : send.startAfter instanceof Date ? sql`${send.startAfter}::timestamptz` : sql`${sql.id(jobsSchema, 'job_now')}() + ${send.startAfter} * interval '1 second'`
      const { rows } = await sql<{ id: string | null }>`select ${sql.id(jobsSchema, 'enqueue')}(${name}, ${asJson(checked.value)}::jsonb, ${runAt}, ${key}, null, ${send.priority ?? 0}, ${asJson(organization)}::jsonb) as id`.execute(target)
      return rows[0]!.id
    }
    const id = options.key === undefined ? await boss.send(name, data as object, send) : await keyed(options.key)
    if (!id) throw new Error(`Job "${name}" was not enqueued`)
    await wakeWhenVisible(target, name, 1)
    return id
  }

  // The jobs without a key go in one multi-row insert, which takes the queue's settings as `send` does, an ordered job's
  // ids from uuidv7() in the list's order; those with a key go through `jobs.enqueue`, row by row in one statement, so
  // each keeps a job waiting for its key as one enqueue does.
  const enqueueMany = async (definition: JobDefinition, target: Db, jobs: readonly EnqueuedJob[]) => {
    const { name } = definition
    if (!definitions.has(name)) throw new Error(`Job "${name}" is not among the app's jobs; export it from the module protobase.config.ts passes as \`jobs\``)
    if (jobs.length === 0) return []
    const organization = organizationOf(target)
    const sends = await Promise.all(
      jobs.map(async ({ payload, options = {} }) => {
        if (options.mode === 'replace') throw new Error(`Job "${name}": enqueueMany keeps a waiting job of a key; replace one with enqueue`)
        const checked = await validatePayload(definition, payload)
        if ('invalid' in checked) throw new Error(checked.invalid)
        const data = jobData(checked.value, organization)
        checkPayloadSize(name, data)
        return { payload: checked.value, data, send: sendOptions(definition.options, options), key: options.key }
      }),
    )
    if (unmade.has(name)) {
      const ids = await enqueueInNewQueue(target, name, queueOptions(definition.options), jobs.map(({ options = {} }, n) => newQueueJob(definition, sends[n]!.payload, options)), organization)
      await wakeWhenVisible(target, name, new Set(ids).size)
      return ids
    }
    const ids: string[] = []
    const unkeyed = sends.flatMap((job, place) => (job.key === undefined ? [{ ...job, place }] : []))
    if (unkeyed.length > 0) {
      const made = definition.options.ordered
        ? (await sql<{ ids: string[] }>`select array(select uuidv7() from generate_series(1, ${unkeyed.length})) as ids`.execute(target)).rows[0]!.ids
        : unkeyed.map(() => randomUUID())
      await boss.insert(name, unkeyed.map((job, n) => ({ ...job.send, id: made[n], data: job.data as object })), { db: jobsDatabase(target) })
      unkeyed.forEach((job, n) => (ids[job.place] = made[n]!))
    }
    const keyed = sends.flatMap((job, place) => (job.key === undefined ? [] : [{ ...job, place }]))
    if (keyed.length > 0) {
      const at = (job: (typeof keyed)[number]) => job.send.startAfter
      const { rows } = await sql<{ id: string | null }>`select ${sql.id(jobsSchema, 'enqueue')}(${name}, j.payload, coalesce(j.run_at, ${sql.id(jobsSchema, 'job_now')}() + j.delay * interval '1 second'), j.key, null, j.priority, ${asJson(organization)}::jsonb) as id
        from unnest(${keyed.map((job) => asJson(job.payload))}::jsonb[], ${keyed.map((job) => (at(job) instanceof Date ? at(job) : null))}::timestamptz[],
          ${keyed.map((job) => (typeof at(job) === 'number' ? at(job) : null))}::float8[], ${keyed.map((job) => job.key!)}::text[], ${keyed.map((job) => job.send.priority ?? 0)}::integer[])
          with ordinality as j(payload, run_at, delay, key, priority, place)
        order by j.place`.execute(target)
      rows.forEach((row, n) => {
        if (!row.id) throw new Error(`Job "${name}" was not enqueued`)
        ids[keyed[n]!.place] = row.id
      })
    }
    // A key listed twice gets one job.
    await wakeWhenVisible(target, name, new Set(ids).size)
    return ids
  }

  const nextDue = async () => (await sql<{ due: Date | null }>`select ${sql.id(jobsSchema, 'next_due')}() as due`.execute(db)).rows[0]!.due

  // Jobs of this app that are due or running now: waiting past their start time, unless a failed job holds back their
  // ordered group, or running within their timeout.
  const pending = async () => {
    const job = sql.id(jobsSchema, 'job')
    const { rows } = await sql<{ count: number }>`
      select count(*)::int as count from ${job} j where j.name = any(${[...definitions.keys()]}::text[]) and (
        (j.state < 'active' and not j.blocked and j.start_after <= now()
          and not (j.policy = 'key_strict_fifo' and exists (
            select 1 from ${job} h where h.name = j.name and h.singleton_key = j.singleton_key and h.state = 'failed')))
        or (j.state = 'active' and j.started_on + j.expire_seconds * interval '1s' > now()))`.execute(db)
    return rows[0]!.count
  }

  // Whether this process's workers are between jobs: none holds a job, and pg-boss runs no statement, such as a woken
  // worker's fetch or a job's completion.
  const settled = () => database.idle() && boss.getWipData().every((worker) => worker.count === 0)

  const drain = async (seconds: number) => {
    if (!work) throw new Error('This process runs no jobs, so it cannot drain them')
    const deadline = Date.now() + seconds * 1000
    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
    for (;;) {
      // A worker fetches when woken, rather than at its next poll.
      for (const name of workers.keys()) wake(name)
      const remaining = await pending()
      if (remaining === 0 || Date.now() >= deadline) return { drained: remaining === 0, remaining, nextDue: await nextDue() }
      // Counts again once the woken workers ran what they fetched, so the counts follow the jobs rather than how fast
      // they ran, and no sooner than 100 ms, for jobs another process runs.
      await sleep(100)
      while (!settled() && Date.now() < deadline) await sleep(10)
    }
  }

  const lanes = (name: string) => {
    const worker = workers.get(name)
    return worker ? boss.getWipData().filter((lane) => lane.workId === worker.id) : []
  }

  // Every lane of the job's worker, so up to its concurrency of the due jobs start at once.
  const wake = (name: string) => {
    for (const lane of lanes(name)) boss.notifyWorker(lane.id)
  }

  // Where the next wake for new jobs starts among each job's lanes.
  const wakeFrom = new Map<string, number>()

  // As many lanes as there are new jobs, as each lane fetches one: the others keep to their poll rather than each
  // fetching, to find nothing, for every job enqueued.
  const wakeFor = (name: string, jobs: number) => {
    const { ids, next } = lanesToWake(lanes(name), wakeFrom.get(name) ?? 0, jobs)
    wakeFrom.set(name, next)
    for (const id of ids) boss.notifyWorker(id)
  }

  // A job enqueued in a transaction is not visible before it commits, so its worker wakes after the commit, and not
  // when it rolls back; on a driver other than the app's, the worker's next poll finds it.
  const wakeWhenVisible = async (target: Db, name: string, jobs: number) => {
    if (!target.isTransaction) {
      wakeFor(name, jobs)
      return
    }
    await afterCommit(target, () => wakeFor(name, jobs))
  }

  let setup: Awaited<ReturnType<typeof writeWhenAllowed>> | undefined
  const runtime: JobsRuntime = {
    works: work,
    enqueue,
    enqueueMany,
    definition: (name) => definitions.get(name),
    wake,
    update: async (next, nextDecrypter, nextDocuments) => {
      wanted = next
      await update(next, nextDecrypter, nextDocuments)
    },
    drain,
    nextDue,
    stop: async () => {
      await setup?.stop()
      await boss.stop({ graceful: true, timeout: shutdownSeconds * 1000 })
      clearCurrentJobs(runtime)
    },
  }
  try {
    if (work) setup = await writeWhenAllowed(takeWork, onError)
    else await update(jobs)
    setCurrentJobs(runtime)
  } catch (error) {
    await setup?.stop()
    await boss.stop({ graceful: false })
    throw error
  }
  return runtime
}
