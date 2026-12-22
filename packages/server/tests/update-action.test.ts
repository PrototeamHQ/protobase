import { Kysely } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { f, resource, view, type AccessContext } from '@protobase/schema'
import { createAdmin } from '../src/create-admin'
import { signTestToken, testAuthenticator } from '../../../test-support/server'
import { openSnapshotDb, testClock } from '../../../test-support/sql-snapshot'

// Operators put hosts into maintenance and note why; viewers only read.
const isIn = (ctx: AccessContext, role: string) => (ctx.user?.roles ?? []).includes(role)
const hosts = resource('hosts')
  .table('hosts')
  .fields({ id: f.integer().readOnly(), name: f.text(), maintenance_since: f.timestamp().optional(), note: f.text().optional() })
  .primaryKey((r) => r.id)
  .access({ read: () => true, list: () => true, update: (ctx) => isIn(ctx, 'operator') })

const hostsView = view<typeof hosts>('hosts').actions((a) => [
  a.update('maintenance', { label: 'Maintenance', when: 'NOT maintenance_since:*', inputs: (i) => [i.text('note', { label: 'Why' })], set: { maintenance_since: '{{@now}}', note: '{{note}}' } }),
])

let db: Kysely<any>
let app: ReturnType<typeof createAdmin>
beforeAll(async () => {
  const pg = await openSnapshotDb('empty')
  await pg.exec(`create table hosts (id integer primary key, name text not null, maintenance_since timestamptz, note text);
    insert into hosts values (1, 'h1', null, null), (2, 'h2', '2026-07-01T00:00:00Z', 'Disk')`)
  db = new Kysely({ dialect: pg.dialect })
  app = createAdmin({ resources: [hosts], views: [hostsView], db, authenticate: testAuthenticator })
})
afterAll(async () => { await db.destroy() })

const headers = (role: string, etag = '*') => ({ authorization: `Bearer ${signTestToken({ sub: 'ann', roles: [role] })}`, 'content-type': 'application/json', 'if-match': etag })
const run = (key: number, body: unknown, role = 'operator', etag?: string) => app.request(`/api/v1/hosts/${key}:update`, { method: 'POST', headers: headers(role, etag), body: JSON.stringify(body) })

describe('an update action', () => {
  it('writes its set as the caller, an answer where it names an input and the moment it runs where it says {{@now}}', async () => {
    const written = await run(1, { action: 'maintenance', inputs: { note: 'Firmware' } })
    expect(written.status).toBe(200)
    expect(written.headers.get('etag')).toBeTruthy()
    expect(await written.json()).toMatchObject({ id: 1, maintenance_since: testClock.toISOString(), note: 'Firmware' })
  })

  it('refuses a record its condition does not hold for, an answer it does not ask for and an action the view does not have', async () => {
    const held = await run(2, { action: 'maintenance', inputs: { note: 'Again' } })
    expect(held.status).toBe(409)
    expect((await held.json()).type).toBe('urn:protobase:problem:action-does-not-apply')
    expect((await run(1, { action: 'maintenance', inputs: { reason: 'x' } })).status).toBe(400)
    expect((await run(1, { action: 'reboot' })).status).toBe(404)
  })

  it("leaves the decision to the resource's update rules, and to the version the caller saw", async () => {
    await db.updateTable('hosts').set({ maintenance_since: null }).where('id', '=', 1).execute()
    expect((await run(1, { action: 'maintenance', inputs: { note: 'x' } }, 'viewer')).status).toBe(403)
    expect((await run(1, { action: 'maintenance', inputs: { note: 'x' } }, 'operator', '"stale"')).status).toBe(412)
  })

  it('is listed in the API description for a caller who may update', async () => {
    const spec = await (await app.request('/api/openapi.json', { headers: headers('operator') })).json()
    expect(spec.paths['/hosts/{key}:update'].post.operationId).toBe('updateFrom_hosts')
  })
})
