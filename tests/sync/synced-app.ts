import { Kysely, sql } from 'kysely'
import { f, resource, syncSource, type SyncPosition, type SyncRule } from '@protobase/schema'
import { createAdmin, startJobs } from '@protobase/server'
import { captureSchemaSql, notificationsSchemaSql } from '@protobase/server/internal/migrations'
import { openPostgresDatabase, statementTimeoutMs } from '../../test-support/postgres-database'
import { startMockCrm, type Behaviour } from './mock-crm'

export type AppOptions = {
  recheck?: string
  overlap?: string
  /** How long a request may take. */
  timeout?: string
  pageSize?: number
  /** Pages by a number of rows to skip. */
  bySkip?: boolean
  /** Asks by POST, with a cursor, or going on from the last row's time where the source sorts by one thing only. */
  bySearch?: 'by cursor' | 'by time'
  map?: Record<string, SyncRule>
  /** How the source reads a time, when not as ISO. */
  timeAs?: (at: Date) => string
  /** Whether the app sends notifications: of a source that stopped to `user-admin`. */
  notifications?: boolean
  /** Whether the companies are synced too. */
  companies?: boolean
  /** Whether changes of a contact's email, phone and score made here are sent back. */
  push?: boolean
  /** How many days the history and the log are kept. */
  days?: number
}

/** A statement as text. */
export const sqlOf = (text: string) => sql<any>`${sql.raw(text)}`

const lists = ({ recheck, pageSize = 10, bySkip = false, timeAs = (at) => at.toISOString() }: AppOptions) => {
  const place = (time: string, { last, skip }: SyncPosition) => ({ size: pageSize, ...(bySkip ? { skip } : last && { at_time: last[time], at_id: last.id }) })
  return {
    rows: 'rows',
    key: { from: 'id', into: 'external_id' },
    everything: (at: SyncPosition) => ({ order: 'newest', ...place('created', at) }),
    changed: (at: SyncPosition) => ({ since: timeAs(at.since), ...place('modified', at) }),
    deleted: (at: SyncPosition) => ({ only: 'deleted', since: timeAs(at.since), ...place('deleted', at) }),
    ...(bySkip && { bySkip }),
    ...(recheck && { recheck }),
  }
}

const searches = (path: string, { bySearch, pageSize = 10, timeAs = (at) => at.toISOString() }: AppOptions) => {
  if (!bySearch) return {}
  const ask = (body: Record<string, unknown>) => ({ request: { method: 'POST', path: `${path}/search`, body: { size: pageSize, ...body } } })
  const after = ({ cursor }: SyncPosition) => cursor && { after: cursor }
  return {
    cursor: 'next.after',
    everything: (at: SyncPosition) => ask({ order: 'newest', ...after(at) }),
    changed: (at: SyncPosition) => ask(bySearch === 'by time' ? { since: at.last?.modified ?? timeAs(at.since) } : { since: timeAs(at.since), ...after(at) }),
    deleted: (at: SyncPosition) => ask({ only: 'deleted', since: timeAs(at.since), ...after(at) }),
  }
}

const resources = (url: string, options: AppOptions) => {
  const crm = syncSource({ name: 'crm', label: 'CRM', url, every: '1 day', overlap: options.overlap ?? '2 minutes', timeout: options.timeout ?? '2 seconds', headers: () => ({ authorization: 'Bearer mock' }), tell: () => ['user-admin'] })
  const bare = resource('companies').table('companies')
    .fields({ id: f.integer().readOnly().dbDefault(), external_id: f.text().optional().readOnly(), name: f.text().readOnly() })
    .primaryKey((r) => r.id)
    .access({ list: ({ user }) => user?.roles?.includes('admin') ?? false })
  const companies = options.companies === false ? bare : bare.sync(crm, { path: 'companies', ...lists(options), ...searches('companies', options), map: { name: 'name' } })
  const [text, whole] = options.push ? [f.text(), f.integer()] : [f.text().readOnly(), f.integer().readOnly()]
  const contacts = resource('contacts').table('contacts')
    .fields({
      id: f.integer().readOnly().dbDefault(), external_id: f.text().optional().readOnly(), name: f.text().readOnly(), email: text.optional(), phone: text.optional(), score: whole, company_id: f.relation('companies').optional().readOnly(),
      // Ours alone, which the map does not name.
      note: f.text().optional(), local_status: f.text().dbDefault(),
    })
    .primaryKey((r) => r.id)
    .sync(crm, {
      path: 'contacts', ...lists(options), ...searches('contacts', options),
      ...(options.push && { push: { update: ({ key, body }) => ({ method: 'PATCH', path: `contacts/${key}`, body }) } }),
      map: options.map ?? { name: { from: (row) => `${row.first} ${row.last}` }, email: 'email', phone: 'phone', score: 'score', company_id: { from: 'company.id', matchBy: 'external_id' } },
    })
  // Contacts first, so their companies are not here yet when they arrive.
  return [contacts, companies]
}

const tables = `create table companies (id integer generated always as identity primary key, external_id text unique, name text not null);
  create table contacts (id integer generated always as identity primary key, external_id text unique, name text not null default '', email text, phone text, score integer not null check (score < 1000), company_id integer references companies on delete set null, note text, local_status text not null default 'open');
  create index on contacts (company_id);`

/** An app with contacts and companies synced from a mock CRM, on a Postgres database of its own, with its real jobs. */
export const openSyncedApp = async (behaviour: Behaviour = {}, options: AppOptions = {}) => {
  const crm = await startMockCrm(behaviour)
  const pg = await openPostgresDatabase('jobs')
  const db = new Kysely<any>({ dialect: pg.dialect })
  const errors: unknown[] = []
  const built = resources(crm.url, options)
  await pg.exec(tables)
  await pg.exec(captureSchemaSql(built.map((one) => one.toModel())))
  if (options.notifications) await pg.exec(notificationsSchemaSql())

  const start = async (given = built) => {
    const admin = await createAdmin({ resources: given, db, authenticate: (request) => ({ user: { id: 'user-ada', roles: request.headers.get('x-role') === 'visitor' ? [] : ['admin'] } }), ...(options.notifications && { notifications: {} }), ...(options.days && { history: { days: options.days } }), options: { statementTimeoutMs } })
    const runtime = await startJobs({ db, jobs: admin.jobs, pollSeconds: 0.5, shutdownSeconds: 2, onError: (error) => errors.push(error) })
    return { admin, runtime }
  }
  let running = await start()
  const all = async <Row = any>(query: ReturnType<typeof sql<Row>>) => (await query.execute(db)).rows
  const settled = async () => {
    const { drained } = await running.runtime.drain(20)
    if (!drained) throw new Error('The jobs did not end')
  }
  const ask = async (method: string, path: string, body?: unknown) => {
    const response = await running.admin.request(`/api/v1/${path}`, { method, ...(body !== undefined && { body: JSON.stringify(body) }), headers: { 'content-type': 'application/json', 'if-match': '*' } })
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`)
    return response.json() as Promise<any>
  }

  const app = {
    crm, db, errors, all, ask, settled,
    /** Starts a poll and does not wait for it. */
    startPoll: () => running.admin.jobs.find((one) => one.name === 'sync.poll.crm')!.enqueue(db),
    poll: async () => {
      await app.startPoll()
      await settled()
    },
    contact: async (externalId: string) => (await all(sql<any>`select * from contacts where external_id = ${externalId}`))[0],
    /** Changes a contact as a person does, by its key here. */
    save: (id: number, values: Record<string, unknown>) => ask('PATCH', `contacts/${id}`, values),
    remove: (id: number) => running.admin.request(`/api/v1/contacts/${id}`, { method: 'DELETE', headers: { 'if-match': '*' } }),
    /** The changes the source does not have yet, by field. */
    pending: () => all(sql<any>`select "key", "field", "old_value", "new_value", "state", "actor" from sync.pending order by "key", "field"`),
    /** What the admins' list of what waits for a person says. */
    issues: async () => ((await ask('GET', 'sync_issues?page_size=100')) as { items: any[] }).items,
    /** The admins' log, oldest first. */
    log: async () => ((await ask('GET', 'sync_log?page_size=100&order_by=id')) as { items: any[] }).items,
    /** The resources whose sync stopped, as the admin app asks for them. */
    stopped: async (role = 'admin') => ((await (await running.admin.request('/api/sync-status', { headers: { 'x-role': role } })).json()) as { stopped: any[] }).stopped,
    notifications: () => all(sql<{ user_id: string; title: string; body: string }>`select "user_id", "title", "body" from notifications.history order by "created_at"`),
    /** Runs the job of this name now. */
    run: async (name: string) => {
      await running.admin.jobs.find((one) => one.name === name)!.enqueue(db)
      await settled()
    },
    /** The errors of the jobs in the admins' list of failed jobs, oldest first. */
    failedJobs: async () => ((await ask('GET', 'failed_jobs?page_size=100&order_by=failed_at')) as { items: { error: string }[] }).items.map((one) => one.error),
    /** Why each read fails, by resource and read. */
    failing: () => all(sql<{ resource: string; read: string; error: string; cause: string }>`select "resource", "read", "error", "cause" from sync.reads where "failed_at" is not null order by 1, 2`),
    /** The rows that could not be taken, and why. */
    problems: () => all(sql<{ resource: string; remote_key: string; problem: string }>`select "resource", "remote_key", "problem" from sync.problems`),
    /** Ours and theirs side by side, as the map makes them. */
    differences: async () => {
      const ours = await all(sql<any>`select t.external_id as id, t.name, coalesce(t.email, '') as email, coalesce(t.phone, '') as phone, t.score, c.external_id as company from contacts t left join companies c on c.id = t.company_id`)
      const theirs = [...crm.records.contacts.values()].map((one) => ({ id: one.id, name: `${one.first} ${one.last}`, email: one.email, phone: one.phone, score: one.score, company: one.company?.id ?? null }))
      const texts = (rows: any[]) => new Set(rows.map((row) => JSON.stringify(row)))
      const [a, b] = [texts(ours), texts(theirs)]
      return { onlyOurs: [...a].filter((one) => !b.has(one)), onlyTheirs: [...b].filter((one) => !a.has(one)), count: ours.length }
    },
    /** Stops the jobs and starts them again as a new process, with another map when given. */
    restart: async (changed?: AppOptions) => {
      await running.runtime.stop()
      running = await start(changed ? resources(crm.url, { ...options, ...changed }) : built)
    },
    close: async () => {
      await running.runtime.stop()
      await pg.close()
      await crm.close()
    },
  }
  return app
}

export const equal = (count: number) => ({ onlyOurs: [], onlyTheirs: [], count })
export type SyncedApp = Awaited<ReturnType<typeof openSyncedApp>>
