import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineJob } from '@protobase/server'
import { startServe } from '../../src/serve/lifecycle'
import { servedConfig } from '../support/served-config'
import { openPostgresDatabase, postgresTemplateReady } from '../../../../test-support/postgres-database'

const env = { port: 0, requestLog: false, filesCleanupMinutes: 0, runJobs: false, startupChecks: false, trustedProxies: [] }

const remind = defineJob({ name: 'remind', run: () => {} })

afterEach(() => {
  vi.restoreAllMocks()
})

// An update holds the app's writes while its migrations apply and its new version starts on trial, so a process that
// runs no jobs must start on a database that refuses every write: here one whose transactions are read only.
describe.skipIf(!(await postgresTemplateReady('jobs')))('protobase serve with jobs off on a database that refuses writes', () => {
  it('starts, answers health and writes nothing, its queues and prunes left for later', async () => {
    const database = await openPostgresDatabase('jobs')
    // A realtime table the prune would delete old broadcasts from.
    await database.exec("create schema realtime; create table realtime.messages (id bigint primary key, extension text not null, inserted_at timestamp not null default localtimestamp)")
    await database.exec(`alter database "${new URL(database.url).pathname.slice(1)}" set default_transaction_read_only = on`)
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})

    const server = await startServe({ config: servedConfig({ jobs: { remind }, authenticate: () => ({ user: { id: 1, roles: ['admin'] } }) }), env: { ...env, databaseUrl: database.url } })
    const health = await fetch(`http://localhost:${server.port}/health`)
    await server.close()

    expect(health.status).toBe(200)
    expect(errors).not.toHaveBeenCalled()
  })
})
