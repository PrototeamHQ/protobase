import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { Kysely } from 'kysely'
import { defineRoles, f, resource, view } from '@protobase/schema'
import { companies, organizations } from '../../../test-support/server'
import { as, createFixtureDb, createTestApp, testAuthenticator, type TestApp } from '../../../test-support/server'
import { createAdmin } from '../src/create-admin'
import type { ReplicaState } from '../src/replica/replica-state'
import { memoryDeviceStore } from '../src/notifications/testing/memory-store'
import { generateVapidKeys } from '../src/notifications/web-push/keys'
import packageJson from '../package.json' with { type: 'json' }
import { openSnapshotDb, type SnapshotDb } from '../../../test-support/sql-snapshot'

let fixture: Awaited<ReturnType<typeof createFixtureDb>>
let app: TestApp
beforeAll(async () => {
  fixture = await createFixtureDb()
  app = createTestApp(fixture)
})
afterAll(async () => { await fixture.db.destroy() })

describe('GET /meta', () => {
  it('returns every resource model with an ETag and X-Meta-Version', async () => {
    const response = await app.request('/api/meta', { headers: as(1) })
    const body = await response.json()
    expect(response.status).toBe(200)
    expect(body.resources.map((r: { name: string }) => r.name)).toEqual(['organizations', 'companies', 'labels', 'lineItems', 'events'])
    expect(body.resources[1]).toMatchObject({ primaryKey: ['id'], tenant: 'organizationId', softDelete: 'deletedAt' })
    expect(body.views).toEqual([])
    expect(response.headers.get('etag')).toMatch(/^"[0-9a-f]{32}"$/)
    expect(body.resources[2].fields.code.default).toEqual({ db: true })
    expect(body.resources[1].fields.status.default).toEqual({ value: 'open' })
    expect(body.protobaseVersion).toBe(packageJson.version)
  })

  it('names what can keep a resource\'s records from being deleted, from the foreign keys in the database', async () => {
    // companies.organization_id references organizations (id) with no `on delete`, so its rows refuse a delete
    const body = await (await app.request('/api/meta', { headers: as(1) })).json()
    expect(body.deleteBlockers).toEqual({ organizations: { pointing: [{ resource: 'companies', field: 'organizationId' }] } })
    // With it, how many operations one batch write takes, so a delete knows up front whether its records fit
    expect(body.maxBatchOperations).toBe(1000)
  })

  it('marks the key unseen when the caller cannot list the records pointing at it', async () => {
    const admins = (ctx: { user: { roles: string[] } }) => ctx.user.roles.includes('admin')
    const hidden = createAdmin({ resources: [organizations, companies.access({ read: admins, list: admins } as never)], db: fixture.db, authenticate: testAuthenticator })
    const body = await (await hidden.request('/api/meta', { headers: as(1, 'viewer') })).json()
    expect(body.deleteBlockers).toEqual({ organizations: { pointing: [], unseen: true } })
  })

  it('serves /meta without the delete guidance while the foreign keys cannot be read, and reads them again on the next', async () => {
    let failing = true
    // The catalog query fails before it reaches the database while `failing` holds
    const db = fixture.db.withPlugin({
      transformQuery: (args) => {
        if (failing && JSON.stringify(args.node).includes('pg_constraint')) throw new Error('The catalog cannot be read')
        return args.node
      },
      transformResult: async (args) => args.result,
    })
    const report = vi.fn()
    const flaky = createAdmin({ resources: [organizations, companies], db, authenticate: testAuthenticator, options: { onUnhandledError: report } })
    const without = await flaky.request('/api/meta', { headers: as(1) })
    expect(without.status).toBe(200)
    const body = await without.json()
    expect(body).not.toHaveProperty('deleteBlockers')
    expect(body).not.toHaveProperty('maxBatchOperations')
    expect(report).toHaveBeenCalledWith(new Error('The catalog cannot be read'))
    failing = false
    expect((await (await flaky.request('/api/meta', { headers: as(1) })).json()).deleteBlockers).toEqual({ organizations: { pointing: [{ resource: 'companies', field: 'organizationId' }] } })
  })

  it('names the app, Protobase unless the platform names it', async () => {
    expect((await (await app.request('/api/meta', { headers: as(1) })).json()).appName).toBe('Protobase')
    vi.stubEnv('PROTOBASE_APP_NAME', 'Shop')
    const named = createAdmin({ resources: [companies], db: fixture.db, authenticate: testAuthenticator })
    vi.unstubAllEnvs()
    expect((await (await named.request('/api/meta', { headers: as(1) })).json()).appName).toBe('Shop')
  })

  it("names the project's own icon only when it has one", async () => {
    expect(await (await app.request('/api/meta', { headers: as(1) })).json()).not.toHaveProperty('appIcon')
    const own = createAdmin({ resources: [companies], db: fixture.db, authenticate: testAuthenticator, icons: { favicon: true, png: [] } })
    expect((await (await own.request('/api/meta', { headers: as(1) })).json()).appIcon).toBe('/protobase.favicon.svg')
  })

  it('names how the replication of a read replica stands, and its change misses the ETag', async () => {
    expect(await (await app.request('/api/meta', { headers: as(1) })).json()).not.toHaveProperty('replica')
    let state: ReplicaState = { replication: 'streaming' }
    const onReplica = createAdmin({ resources: [companies], db: fixture.db, authenticate: testAuthenticator, replica: { state: () => state, stop: async () => {} } })
    const streaming = await onReplica.request('/api/meta', { headers: as(1) })
    expect((await streaming.json()).replica).toEqual({ replication: 'streaming' })
    state = { replication: 'disconnected', replayedAt: '2026-08-01T12:00:00.000Z' }
    const disconnected = await onReplica.request('/api/meta', { headers: as(1, 'admin', { 'if-none-match': streaming.headers.get('etag')! }) })
    expect(disconnected.status).toBe(200)
    expect((await disconnected.json()).replica).toEqual({ replication: 'disconnected', replayedAt: '2026-08-01T12:00:00.000Z' })
  })

  it('answers 304 when If-None-Match matches, and still sends X-Meta-Version', async () => {
    const first = await app.request('/api/meta', { headers: as(1) })
    const second = await app.request('/api/meta', { headers: as(1, 'admin', { 'if-none-match': first.headers.get('etag')! }) })
    expect(second.status).toBe(304)
    expect(await second.text()).toBe('')
    expect(second.headers.get('x-meta-version')).toBe(first.headers.get('x-meta-version'))
    const other = await app.request('/api/meta', { headers: as(1, 'admin', { 'if-none-match': '"stale"' }) })
    expect(other.status).toBe(200)
  })

  it('includes the views that were passed in, value labels too, and changes version with them', async () => {
    const withView = createAdmin({
      resources: [companies],
      views: [view<typeof companies>('companies').names({ singular: 'Company', plural: 'Companies' }).fields((r) => ({ status: r.status.valueLabels({ won: 'Closed won' }) }))],
      db: fixture.db,
      authenticate: testAuthenticator,
    })
    const body = await (await withView.request('/api/meta', { headers: as(1) })).json()
    expect(body.views[0]).toMatchObject({ resource: 'companies', names: { plural: 'Companies' }, fields: { status: { valueLabels: { won: 'Closed won' } } } })
    const plain = await app.request('/api/meta', { headers: as(1) })
    expect((await withView.request('/api/meta', { headers: as(1) })).headers.get('x-meta-version')).not.toBe(plain.headers.get('x-meta-version'))
  })

  it('evaluates permissions per resource for the caller, and the ETag varies with them', async () => {
    const admin = await app.request('/api/meta', { headers: as(1, 'admin') })
    const viewer = await app.request('/api/meta', { headers: as(1, 'viewer') })
    const sales = await app.request('/api/meta', { headers: as(1, 'restricted') })
    expect((await admin.json()).permissions.companies).toEqual({ read: true, create: true, update: true, delete: true, conditional: [] })
    expect((await viewer.json()).permissions.companies).toMatchObject({ delete: false, create: true })
    expect((await sales.json()).permissions.labels.conditional).toEqual(['create', 'update'])
    expect(viewer.headers.get('etag')).not.toBe(admin.headers.get('etag'))
    expect(viewer.headers.get('x-meta-version')).not.toBe(admin.headers.get('x-meta-version'))
    expect((await app.request('/api/meta', { headers: as(2, 'admin') })).headers.get('x-meta-version')).toBe(admin.headers.get('x-meta-version'))
    const again = await app.request('/api/meta', { headers: as(1, 'viewer', { 'if-none-match': viewer.headers.get('etag')! }) })
    expect(again.status).toBe(304)
    const crossed = await app.request('/api/meta', { headers: as(1, 'admin', { 'if-none-match': viewer.headers.get('etag')! }) })
    expect(crossed.status).toBe(200)
  })

  it('keeps X-Meta-Version stable across requests and endpoints, and independent of the per-caller ETag', async () => {
    const first = await app.request('/api/meta', { headers: as(1, 'admin') })
    const again = await app.request('/api/meta', { headers: as(1, 'admin', { 'if-none-match': first.headers.get('etag')! }) })
    const listed = await app.request('/api/v1/companies', { headers: as(1, 'admin') })
    const version = first.headers.get('x-meta-version')
    expect(again.headers.get('x-meta-version')).toBe(version)
    expect(listed.headers.get('x-meta-version')).toBe(version)
    // Clients compare versions with versions: the ETag hashes the whole body for this caller, the version only models and roles.
    expect(first.headers.get('etag')!.replace(/"/g, '')).not.toBe(version)
  })

  it('sends X-Meta-Version on errors too', async () => {
    const response = await app.request('/api/v1/nothing', { headers: as(1) })
    expect(response.status).toBe(404)
    expect(response.headers.get('x-meta-version')).toMatch(/^[0-9a-f]{32}$/)
  })
})

describe('resource names and system endpoints', () => {
  it('keeps /api/v1 for resources only, so a table may be called meta or docs', async () => {
    const odd = resource('meta').table('meta_rows').fields({ id: f.integer().readOnly().filterable().sortable() }).primaryKey((r) => r.id)
    const docsTable = resource('docs').table('docs_rows').fields({ id: f.integer().readOnly().filterable().sortable() }).primaryKey((r) => r.id)
    const pg = await openSnapshotDb('empty')
    await pg.exec('create table meta_rows (id integer primary key); create table docs_rows (id integer primary key); insert into meta_rows values (1); insert into docs_rows values (7)')
    const odds = createAdmin({ resources: [odd, docsTable], db: new Kysely({ dialect: pg.dialect }), authenticate: testAuthenticator })
    expect((await (await odds.request('/api/v1/meta', { headers: as(1) })).json()).items).toEqual([expect.objectContaining({ id: 1 })])
    expect((await (await odds.request('/api/v1/docs/7', { headers: as(1) })).json()).id).toBe(7)
    const system = await (await odds.request('/api/meta', { headers: as(1) })).json()
    expect(system.resources.map((r: { name: string }) => r.name)).toEqual(['meta', 'docs'])
    expect((await odds.request('/api/openapi.json', { headers: as(1) })).status).toBe(200)
  })
})

describe('GET /meta with notifications', () => {
  const keys = generateVapidKeys()
  const subject = 'mailto:push-contact@example.com'
  const vapid = { PROTOBASE_VAPID_PUBLIC_KEY: keys.publicKey, PROTOBASE_VAPID_PRIVATE_KEY: keys.privateKey, PROTOBASE_VAPID_SUBJECT: subject }
  const roles = defineRoles({ anonymous: [], admin: [] })
  const adminWith = (env: Record<string, string>, notifications: Parameters<typeof createAdmin>[0]['notifications'] | false = { store: memoryDeviceStore() }) => {
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value)
    try {
      return createAdmin({ resources: [], db: fixture.db, authenticate: testAuthenticator, ...(notifications && { notifications }), options: { roles } })
    } finally {
      vi.unstubAllEnvs()
    }
  }
  const metaText = async (admin: ReturnType<typeof createAdmin>) => {
    const response = await admin.request('/api/meta')
    expect(response.status).toBe(200)
    return response.text()
  }

  it('names the VAPID public key to an anonymous caller, and neither the private key nor the subject', async () => {
    const text = await metaText(adminWith(vapid))
    expect(JSON.parse(text).notifications).toEqual({ bell: true, webPushKey: keys.publicKey })
    expect(text).not.toContain(keys.privateKey)
    expect(text).not.toContain('push-contact')
  })

  it('names no key when Web Push is off, and nothing when notifications are', async () => {
    expect(JSON.parse(await metaText(adminWith({}))).notifications).toEqual({ bell: true })
    expect(JSON.parse(await metaText(adminWith(vapid, false)))).not.toHaveProperty('notifications')
  })

  it('names no bell with ui: false, which keeps the key', async () => {
    expect(JSON.parse(await metaText(adminWith({}, { ui: false, store: memoryDeviceStore() })))).not.toHaveProperty('notifications')
    expect(JSON.parse(await metaText(adminWith(vapid, { ui: false, store: memoryDeviceStore() }))).notifications).toEqual({ webPushKey: keys.publicKey })
  })

  it("names a web sender's own public key in place of the built-in one", async () => {
    const own = generateVapidKeys().publicKey
    const text = await metaText(adminWith(vapid, { store: memoryDeviceStore(), senders: [{ kinds: ['web'], publicKey: own, send: async () => [] }] }))
    expect(JSON.parse(text).notifications).toEqual({ bell: true, webPushKey: own })
    expect(text).not.toContain(keys.publicKey)
  })

  it('stops at startup on a VAPID mistake', () => {
    expect(() => adminWith({ PROTOBASE_VAPID_PRIVATE_KEY: keys.privateKey })).toThrow('PROTOBASE_VAPID_PUBLIC_KEY and PROTOBASE_VAPID_SUBJECT must be set')
  })
})
