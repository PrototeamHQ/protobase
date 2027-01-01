import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { sql, type Kysely } from 'kysely'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { f, resource } from '@protobase/schema'
import { createAdmin, startJobs, subscription, type JobsRuntime } from '@protobase/server'
import { captureSchemaSql } from '@protobase/server/internal/migrations'
import { openPostgresDatabase, postgresTemplateReady, statementTimeoutMs, type PostgresDatabase } from '../../test-support/postgres-database'

// Workers poll on real timers, which a busy machine stretches.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 })

const orders = resource('orders')
  .table('orders')
  .fields({ id: f.integer().readOnly(), status: f.text() })
  .primaryKey((r) => r.id)
  .events((e) => e.crud())

// A receiver that answers nobody until `answer`, keeping whether each request is still open.
const startHangingReceiver = async () => {
  const held: Array<{ response: ServerResponse; open: boolean }> = []
  const server = createServer((request, response) => {
    const entry = { response, open: true }
    response.on('close', () => void (entry.open = false))
    request.resume()
    held.push(entry)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${port}/hook`,
    held,
    answer: () => held.forEach(({ response }) => response.end('ok')),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}

describe.skipIf(!(await postgresTemplateReady('jobs')))('a slow webhook receiver on Postgres', () => {
  let pg: PostgresDatabase
  let db: Kysely<any>
  let runtime: JobsRuntime
  let admin: Awaited<ReturnType<typeof createAdmin>>
  let receiver: Awaited<ReturnType<typeof startHangingReceiver>>
  const logged: string[] = []
  const errors: unknown[] = []

  beforeAll(async () => {
    pg = await openPostgresDatabase('jobs')
    db = pg.db
    await pg.exec('create table orders (id integer generated always as identity primary key, status text not null)')
    await pg.exec(captureSchemaSql([orders.toModel()]))
    receiver = await startHangingReceiver()
    vi.spyOn(console, 'log').mockImplementation((line: string) => void logged.push(line))
    admin = await createAdmin({
      resources: [orders],
      db,
      authenticate: () => ({ user: { id: 'u1', roles: ['admin'] } }),
      subscriptions: [subscription('hook', { events: ['orders.created'], url: receiver.url })],
      options: { statementTimeoutMs },
    })
    runtime = await startJobs({ db, jobs: admin.jobs, pollSeconds: 0.5, shutdownSeconds: 5, onError: (error) => errors.push(error) })
  })

  afterAll(async () => {
    await runtime?.stop()
    vi.restoreAllMocks()
    await receiver?.close()
    await pg?.close()
    expect(errors).toEqual([])
  })

  it('commits the dispatch of a write while the webhook of that write is still waiting on its receiver', async () => {
    const body = JSON.stringify({ status: 'open' })
    expect((await admin.request('/api/v1/orders', { method: 'POST', headers: { 'content-type': 'application/json' }, body })).status).toBe(201)
    // The dispatch took the write out of the outbox, in the transaction that queued its delivery: one that tried the
    // receiver first would still wait on it, for 15 s, before it committed.
    await vi.waitFor(async () => expect((await sql<{ left: string }>`select count(*)::text as left from changes.outbox`.execute(db)).rows[0]!.left).toBe('0'), { timeout: 10_000, interval: 25 })
    expect(receiver.held.filter(({ open }) => !open)).toEqual([])
    await vi.waitFor(() => expect(receiver.held).toHaveLength(1), { timeout: 15_000, interval: 25 })
    receiver.answer()
    await vi.waitFor(() => expect(logged.some((line) => /^webhook hook orders\.created \S+ delivered \(200\)$/.test(line))).toBe(true), { timeout: 15_000, interval: 25 })
  })
})
