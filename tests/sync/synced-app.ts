import { Kysely, sql } from 'kysely'
import { f, resource, syncSource, type SyncConflict, type SyncPosition, type SyncPush, type SyncRule } from '@protobase/schema'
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
  /** Whether the source has a list of what was deleted. Default true. */
  listsDeletes?: boolean
  /** Whether a deleted contact is only marked as such. */
  softDelete?: boolean
  /** The type of the column that keeps a contact's id of the source. Default text. */
  idAs?: 'integer'
  /** The type of a contact's own key. Default integer. */
  keyAs?: 'text'
  /** How the source reads a time, when not as ISO. */
  timeAs?: (at: Date) => string
  /** Whether the app sends notifications: of a source that stopped to `user-admin`. */
  notifications?: boolean
  /** Whom the source tells that it stopped, in place of `user-admin`. */
  tell?: () => readonly string[]
  /** Whether the companies are synced too. */
  companies?: boolean
  /** Whether changes of a contact made here are sent back, and contacts made here are made there. Default true. */
  push?: boolean
  /** Whether contacts made here are made there. Default true. */
  creates?: boolean
  /** Whether the records to send are read first. Default true. */
  readFirst?: boolean
  /** Whether the app reads why a write was refused. Default true. */
  readsRefusals?: boolean
  /** How the app reads that, in place of its own way. */
  refusal?: SyncPush['refusal']
  /** Whether the source's people are matched with the app's users, Ada and Ben. */
  users?: boolean
  /** Whether each change sent leaves a link in the source's `internal` field. */
  stamp?: boolean
  /** Where the app is served, for links to it. Default `appAt` with a stamp. */
  origin?: string
  /** Whether requests are signed in to as the person themselves. */
  ownSignIn?: boolean
  conflict?: SyncConflict
  resourceConflict?: SyncConflict
  scoreConflict?: SyncConflict
  /** How many days the history and the log are kept. */
  days?: number
}

/** The app's own users, whose addresses two of the mock's people have. */
const accounts: Record<string, string> = { 'ada@crm.test': 'user-ada', 'ben@crm.test': 'user-ben' }

/** Where the app with a stamp is served. */
export const appAt = 'https://app.test'

/** A statement as text. */
export const sqlOf = (text: string) => sql<any>`${sql.raw(text)}`

const lists = ({ recheck, pageSize = 10, bySkip = false, listsDeletes = true, timeAs = (at) => at.toISOString() }: AppOptions) => {
  const place = (time: string, { last, skip }: SyncPosition) => ({ size: pageSize, ...(bySkip ? { skip } : last && { at_time: last[time], at_id: last.id }) })
  return {
    rows: 'rows',
    key: { from: 'id', into: 'external_id' },
    everything: (at: SyncPosition) => ({ order: 'newest', ...place('created', at) }),
    changed: (at: SyncPosition) => ({ since: timeAs(at.since), ...place('modified', at) }),
    ...(listsDeletes && { deleted: (at: SyncPosition) => ({ only: 'deleted', since: timeAs(at.since), ...place('deleted', at) }) }),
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

const pushes = ({ resourceConflict, creates = true, readsRefusals = true, refusal = ({ body: { error, field } }) => ({ reason: error, ...(field && { fields: { [field]: error } }) }) }: AppOptions): SyncPush => ({
  update: ({ key, body, user }) => ({ method: 'PATCH', path: `contacts/${key}`, body, ...(user && { headers: { 'x-person': user.id } }) }),
  ...(creates && { create: { key: 'record.id', request: ({ id, body, user }) => ({ method: 'POST', path: 'contacts', body: { id, ...body }, ...(user && { headers: { 'x-person': user.id } }) }) } }),
  ...(resourceConflict && { conflict: resourceConflict }),
  ...(readsRefusals && { refusal }),
})

const mapOf = ({ map, push = true, scoreConflict }: AppOptions): Record<string, SyncRule> =>
  map ?? {
    name: { from: (row) => `${row.first} ${row.last}` }, email: 'email', phone: 'phone', score: scoreConflict ? { from: 'score', conflict: scoreConflict } : 'score',
    company_id: { from: 'company.id', matchBy: 'external_id', ...(push && { to: (id: unknown) => ({ company: id === null ? null : { id } }) }) },
  }

const resources = (url: string, options: AppOptions) => {
  const { push = true, readFirst = true, conflict, users = false, stamp = false } = options
  const crm = syncSource({
    name: 'crm', label: 'CRM', url, every: '1 day', overlap: options.overlap ?? '2 minutes', timeout: options.timeout ?? '2 seconds', tell: options.tell ?? (() => ['user-admin']),
    // Signed in as the person whose change it is, beside the token of the app.
    headers: ({ user }) => ({ authorization: 'Bearer mock', ...(user && { 'x-signed-in': user.email }) }),
    ...(conflict && { conflict }),
    ...(stamp && { stamp: ({ url: link }: { url: string }) => ({ internal: link }) }),
    ...(users && { users: { ...(options.ownSignIn && { ownSignIn: true }), path: 'people', rows: 'people', id: 'id', email: 'mail', name: 'name', cursor: 'next', ask: ({ cursor }) => ({ after: cursor }), match: async (emails) => Object.fromEntries(emails.flatMap((email) => (accounts[email] ? [[email, accounts[email]!]] : []))) } }),
  })
  const bare = resource('companies').table('companies')
    .fields({ id: f.integer().readOnly().dbDefault(), external_id: f.text().optional().readOnly(), name: f.text().readOnly(), code: f.uuid().optional(), number: f.integer().optional().formula('id + 1000') })
    .primaryKey((r) => r.id)
    .access({ list: ({ user }) => user?.roles?.includes('admin') ?? false })
  const companies = options.companies === false ? bare : bare.sync(crm, { path: 'companies', ...lists(options), ...searches('companies', options), map: { name: 'name' } })
  const mine = (field: any) => (push ? field : field.readOnly())
  const plain = resource('contacts').table('contacts')
    .fields({
      id: (options.keyAs === 'text' ? f.text() : f.integer()).readOnly().dbDefault(), external_id: (options.idAs === 'integer' ? f.integer() : f.text()).optional().readOnly(), name: f.text().readOnly(), email: mine(f.text().optional()), phone: mine(f.text().optional()), score: mine(f.integer()), company_id: mine(f.relation('companies').optional()),
      // Ours alone, which the map does not name.
      note: f.text().optional(), local_status: f.text().dbDefault(), deleted_at: f.timestamp().optional().readOnly(),
    })
    .primaryKey((r) => r.id)
  const contacts = (options.softDelete ? plain.softDelete((r) => r.deleted_at) : plain).sync(crm, {
    path: 'contacts', ...lists(options), ...searches('contacts', options),
    changedAt: 'modified', changedBy: ['author'],
    ...(readFirst && { byKeys: (keys: readonly string[]) => ({ ids: keys.join(',') }) }),
    ...(push && { push: pushes(options) }),
    map: mapOf(options),
  })
  // Contacts first, so their companies are not here yet when they arrive.
  return [contacts, companies]
}

const tables = ({ idAs, keyAs }: AppOptions) => `create table companies (id integer generated always as identity primary key, external_id text unique, name text not null, code uuid unique, number integer generated always as (id + 1000) stored unique);
  create table contacts (id ${keyAs === 'text' ? `text primary key default 'a/b c%2F,' || gen_random_uuid()` : 'integer generated always as identity primary key'}, external_id ${idAs ?? 'text'} unique, name text not null default '', email text, phone text, score integer not null default 1 check (score < 1000), company_id integer references companies on delete set null, note text, local_status text not null default 'open', deleted_at timestamptz);
  create index on contacts (company_id);`

/** An app with contacts and companies synced from a mock CRM, on a Postgres database of its own, with its real jobs. */
export const openSyncedApp = async (behaviour: Behaviour = {}, options: AppOptions = {}) => {
  const crm = await startMockCrm(behaviour)
  const pg = await openPostgresDatabase('jobs')
  const statements: string[] = []
  const db = new Kysely<any>({ dialect: pg.dialect, log: (event) => void statements.push(event.query.sql) })
  const errors: unknown[] = []
  const built = resources(crm.url, options)
  await pg.exec(tables(options))
  await pg.exec(captureSchemaSql(built.map((one) => one.toModel())))
  if (options.notifications) await pg.exec(notificationsSchemaSql())

  const start = async (given = built) => {
    const admin = await createAdmin({ resources: given, db, authenticate: (request) => ({ user: { id: request.headers.get('x-user') ?? 'user-ada', roles: request.headers.get('x-role') === 'visitor' ? [] : ['admin'] } }), ...(options.notifications && { notifications: {} }), ...(options.days && { history: { days: options.days } }), options: { statementTimeoutMs, ...((options.origin ?? options.stamp) && { origin: options.origin ?? appAt }) } })
    const runtime = await startJobs({ db, jobs: admin.jobs, pollSeconds: 0.5, shutdownSeconds: 2, onError: (error) => errors.push(error) })
    return { admin, runtime }
  }
  let running = await start()
  const all = async <Row = any>(query: ReturnType<typeof sql<Row>>) => (await query.execute(db)).rows
  const settled = async () => {
    const { drained } = await running.runtime.drain(20)
    if (!drained) throw new Error('The jobs did not end')
  }
  const ask = async (method: string, path: string, body?: unknown, as = 'user-ada') => {
    const response = await running.admin.request(`/api/v1/${path}`, { method, ...(body !== undefined && { body: JSON.stringify(body) }), headers: { 'content-type': 'application/json', 'if-match': '*', 'x-user': as } })
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`)
    return response.json() as Promise<any>
  }

  const app = {
    crm, db, errors, statements, all, ask, settled,
    /** Starts a poll and does not wait for it. */
    startPoll: () => running.admin.jobs.find((one) => one.name === 'sync.poll.crm')!.enqueue(db),
    poll: async () => {
      await app.startPoll()
      await settled()
    },
    /** Asks for a page of everything once more, as a job does that waited while another read the last one. */
    readEverything: async () => {
      await running.admin.jobs.find((one) => one.name === 'sync.everything')!.enqueue(db, { resource: 'contacts' })
      await settled()
    },
    contact: async (externalId: string) => (await all(sql<any>`select * from contacts where external_id = ${externalId}`))[0],
    /** Changes a contact as a person does, by its key here. */
    save: (id: number, values: Record<string, unknown>, as?: string) => ask('PATCH', `contacts/${id}`, values, as),
    add: async (values: Record<string, unknown>, as?: string) => ((await ask('POST', 'contacts', values, as)) as { id: number }).id,
    /** Chooses whose value stays of what waits for a person. */
    settle: (id: number, keep: Record<string, 'ours' | 'theirs'>, as?: string) => ask('POST', `contacts/${id}:settle`, { keep }, as),
    /** Hides what waits for a person from whoever made the change. */
    ignore: (id: number, fields: string[], as?: string) => ask('POST', `contacts/${id}:settle`, { ignore: fields }, as),
    /** A record's changes the source does not have, as its page reads them. */
    recordSync: (id: number) => ask('GET', `contacts/${id}:sync`),
    /** A record's history as its page reads it, newest first. */
    history: async (id: number, query = '') => ((await ask('GET', `contacts/${id}:history${query}`)) as { items: any[] }).items,
    remove: (id: number) => running.admin.request(`/api/v1/contacts/${id}`, { method: 'DELETE', headers: { 'if-match': '*' } }),
    /** The changes the source does not have yet, by field. */
    pending: () => all(sql<any>`select "key", "field", "old_value", "new_value", "source_value", "state", "actor", "error" from sync.pending order by "key", "field"`),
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
