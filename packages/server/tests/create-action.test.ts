import { Kysely } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { f, resource, view, type AccessContext } from '@protobase/schema'
import { createAdmin } from '../src/create-admin'
import { signTestToken, testAuthenticator } from '../../../test-support/server'
import { openSnapshotDb } from '../../../test-support/sql-snapshot'

// Operators start machines by creating an operation for them; viewers only read; auditors may not see the host.
const isIn = (ctx: AccessContext, role: string) => (ctx.user?.roles ?? []).includes(role)
const machines = resource('machines')
  .table('machines')
  .fields({
    id: f.integer().readOnly(),
    name: f.text(),
    status: f.enum(['running', 'stopped']),
    host_id: f.integer().access({ read: (ctx) => !isIn(ctx, 'auditor') }),
  })
  .primaryKey((r) => r.id)
  .access({ read: () => true, list: () => true })

const operations = resource('operations')
  .table('operations')
  .fields({ id: f.integer().readOnly(), kind: f.text(), machine_id: f.integer(), host_id: f.integer().optional(), note: f.text().optional() })
  .primaryKey((r) => r.id)
  .access({ read: () => true, list: () => true, create: (ctx) => isIn(ctx, 'operator') || isIn(ctx, 'auditor') })

const machinesView = view<typeof machines>('machines').actions((a) => [
  a.create('start', { label: 'Start', when: "status = 'stopped'", resource: 'operations', values: { kind: 'machine.start', machine_id: '{{id}}', host_id: '{{host_id}}' } }),
  a.create('annotate', { label: 'Annotate', resource: 'operations', inputs: (i) => [i.text('note', { label: 'Note' })], values: { kind: 'machine.note', machine_id: '{{id}}', note: '{{@form.note}} on {{name}}' } }),
])

let db: Kysely<any>
let app: ReturnType<typeof createAdmin>
beforeAll(async () => {
  const pg = await openSnapshotDb('empty')
  await pg.exec(`create table machines (id integer primary key, name text not null, status text not null, host_id integer not null);
    create table operations (id integer generated always as identity primary key, kind text not null, machine_id integer not null, host_id integer, note text);
    insert into machines values (1, 'web-1', 'stopped', 4), (2, 'web-2', 'running', 4)`)
  db = new Kysely({ dialect: pg.dialect })
  app = createAdmin({ resources: [machines, operations], views: [machinesView], db, authenticate: testAuthenticator })
})
afterAll(async () => { await db.destroy() })

const headers = (role: string) => ({ authorization: `Bearer ${signTestToken({ sub: 'ann', roles: [role] })}`, 'content-type': 'application/json' })
const run = (key: number, body: unknown, role = 'operator') => app.request(`/api/v1/machines/${key}:create`, { method: 'POST', headers: headers(role), body: JSON.stringify(body) })
const actionNames = async (role: string) => {
  const meta = await (await app.request('/api/meta', { headers: headers(role) })).json()
  return meta.views.find((entry: { resource: string }) => entry.resource === 'machines').actions.map((action: { name: string }) => action.name)
}

describe('a create action', () => {
  it('creates the record of its resource as the caller, its values filled from the record', async () => {
    const created = await run(1, { action: 'start' })
    expect(created.status).toBe(201)
    expect(created.headers.get('location')).toBe('/api/v1/operations/1')
    expect(await created.json()).toMatchObject({ id: 1, kind: 'machine.start', machine_id: 1, host_id: 4, note: null })
  })

  it('fills its values from the answers to its inputs, and refuses an answer it does not ask for', async () => {
    const created = await run(2, { action: 'annotate', inputs: { note: 'Patched' } })
    expect(created.status).toBe(201)
    expect(await created.json()).toMatchObject({ kind: 'machine.note', machine_id: 2, note: 'Patched on web-2' })
    expect((await run(2, { action: 'annotate', inputs: { reason: 'x' } })).status).toBe(400)
  })

  it('refuses a record its condition does not hold for, and an action the view does not have', async () => {
    const running = await run(2, { action: 'start' })
    expect(running.status).toBe(409)
    expect((await running.json()).type).toBe('urn:protobase:problem:action-does-not-apply')
    expect((await run(1, { action: 'stop' })).status).toBe(404)
  })

  it("leaves the decision to the created resource's access rules, and to the fields the caller may read", async () => {
    expect((await run(1, { action: 'start' }, 'viewer')).status).toBe(403)
    const unreadable = await run(1, { action: 'start' }, 'auditor')
    expect(unreadable.status).toBe(403)
    expect((await unreadable.json()).type).toBe('urn:protobase:problem:create-action-forbidden')
  })

  it('is served in /meta only to a caller who may create the record from fields they may read', async () => {
    expect(await actionNames('operator')).toEqual(['start', 'annotate'])
    expect(await actionNames('auditor')).toEqual(['annotate'])
    expect(await actionNames('viewer')).toEqual([])
  })
})
