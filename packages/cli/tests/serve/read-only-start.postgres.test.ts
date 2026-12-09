import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineJob, jobsSchema } from '@protobase/server'
import { startServe } from '../../src/serve/lifecycle'
import { servedConfig } from '../support/served-config'
import { openPostgresDatabase, postgresTemplateReady } from '../../../../test-support/postgres-database'

const env = { port: 0, requestLog: false, filesCleanupMinutes: 0, runJobs: false, startupChecks: false, trustedProxies: [] }

const remind = defineJob({ name: 'remind', run: () => {} })

const config = () => servedConfig({ jobs: { remind }, authenticate: () => ({ user: { id: 1, roles: ['admin'] } }) })

// Past the first round of every poller a starting server runs within seconds: pg-boss's flow gate every 5 seconds, a
// worker's fetch every 2, and the jobs' setup tried again every 5.
const pastFirstPolls = () => new Promise((resolve) => setTimeout(resolve, 7_000))

// As an update's write freeze does: a statement trigger on every table refuses each write with SQLSTATE 25006 until
// the function is replaced by one that lets them through.
const freeze = `
  create function public.protobase_write_freeze() returns trigger language plpgsql as $$
  begin raise exception 'the app is read-only while it is being updated' using errcode = 'read_only_sql_transaction'; end $$;
  do $$ declare target regclass; begin
    for target in select c.oid::regclass from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind in ('r', 'p') and n.nspname not in ('pg_catalog', 'information_schema') loop
      execute format('create trigger protobase_write_freeze before insert or update or delete or truncate on %s for each statement execute function public.protobase_write_freeze()', target);
    end loop;
  end $$`
const thaw = 'create or replace function public.protobase_write_freeze() returns trigger language plpgsql as $$ begin return null; end $$'

afterEach(() => {
  vi.restoreAllMocks()
})

// An update holds the app's writes while its migrations apply and its new version starts on trial, so a server must
// start on a database that refuses every write and keep serving through its pollers' first rounds.
describe.skipIf(!(await postgresTemplateReady('jobs')))('protobase serve on a database that refuses writes', () => {
  it('with jobs off starts, answers health and writes nothing, its queues and prunes left for later', async () => {
    const database = await openPostgresDatabase('jobs')
    // A realtime table the prune would delete old broadcasts from.
    await database.exec("create schema realtime; create table realtime.messages (id bigint primary key, extension text not null, inserted_at timestamp not null default localtimestamp)")
    await database.exec(`alter database "${new URL(database.url).pathname.slice(1)}" set default_transaction_read_only = on`)
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})

    const server = await startServe({ config: config(), env: { ...env, databaseUrl: database.url } })
    const health = await fetch(`http://localhost:${server.port}/health`)
    await pastFirstPolls()
    await server.close()

    expect(health.status).toBe(200)
    expect(errors).not.toHaveBeenCalled()
  }, 20_000)

  it('with jobs on starts, answers health and only enqueues, then makes its queues and works once writes return', async () => {
    const database = await openPostgresDatabase('jobs')
    await database.exec(freeze)
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const queues = async () => (await database.db.selectFrom(`${jobsSchema}.queue`).select('name').execute()).map((row) => row.name)

    const server = await startServe({ config: config(), env: { ...env, runJobs: true, databaseUrl: database.url } })
    const health = await fetch(`http://localhost:${server.port}/health`)
    await pastFirstPolls()
    const frozenQueues = await queues()
    await database.exec(thaw)
    await vi.waitFor(async () => expect(await queues()).toContain('remind'), { timeout: 10_000, interval: 200 })
    await server.close()

    expect(health.status).toBe(200)
    expect(frozenQueues).not.toContain('remind')
    expect(errors).not.toHaveBeenCalled()
  }, 30_000)
})
