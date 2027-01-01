import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { defineRoles, f, resource } from '@protobase/schema'
import { createAdmin } from '@protobase/server'
import { openPostgresDatabase, postgresTemplateReady, type PostgresDatabase } from '../../../test-support/postgres-database'
import { signTestToken, testAuthenticator } from '../../../test-support/server'

// Notes that name what they are on in two text fields (`.parentNamedBy()`), on real Postgres, which reads each key as the
// type of the key of its resource.

const notes = resource('notes')
  .table('notes')
  .fields({ id: f.integer().readOnly().filterable().sortable(), on: f.text().filterable(), key: f.text() })
  .primaryKey((r) => r.id)
  .parentNamedBy((r) => ({ resource: r.on, key: r.key }), { jobs: 'id', regions: 'code', vans: 'id', notes: 'id' })
const jobs = resource('jobs').table('jobs').fields({ id: f.integer(), state: f.text().filterable() }).primaryKey((r) => r.id)
const regions = resource('regions').table('regions').fields({ code: f.text(), state: f.text().filterable() }).primaryKey((r) => r.code)
const vans = resource('vans').table('vans').fields({ id: f.uuid(), state: f.text().filterable() }).primaryKey((r) => r.id)

const open = { filter: 'state = "open"' }
const roles = defineRoles<'notes' | 'jobs' | 'regions' | 'vans'>({
  reader: ['notes.read', { 'jobs.read': open }, { 'regions.read': open }, { 'vans.read': open }],
  drivers: ['notes.read', 'vans.read'],
})
const [openVan, closedVan] = ['6f1c2a8e-3b1d-4c55-9a57-0d2f6a4b8c01', '6f1c2a8e-3b1d-4c55-9a57-0d2f6a4b8c02']

describe.skipIf(!(await postgresTemplateReady('empty')))('notes that name their parent', () => {
  let database: PostgresDatabase
  let app: Awaited<ReturnType<typeof createAdmin>>

  beforeAll(async () => {
    database = await openPostgresDatabase('empty')
    await database.exec(`
      create table jobs (id integer primary key, state text not null);
      create table regions (code text primary key, state text not null);
      create table vans (id uuid primary key, state text not null);
      create table notes (id integer primary key, "on" text not null, key text not null);
      create index on notes ("on");
      create index on jobs (state); create index on regions (state); create index on vans (state);
      insert into jobs values (1, 'open'), (2, 'closed');
      insert into regions values ('north', 'open'), ('1', 'open'), ('south', 'closed');
      insert into vans values ('${openVan}', 'open'), ('${closedVan}', 'closed');
      insert into notes values
        (1, 'jobs', '1'), (2, 'jobs', '2'), (3, 'regions', 'north'), (4, 'regions', '1'), (5, 'regions', 'south'), (6, 'vans', '${openVan}'), (7, 'vans', '${closedVan}'),
        (11, 'jobs', 'north'), (12, 'jobs', ''), (13, 'jobs', '99999999999999999999'), (14, 'vans', '1'), (15, 'regions', 'north '), (16, 'tags', '1'), (17, 'jobs', '404'),
        (21, 'notes', '1'), (22, 'notes', '2');`)
    app = await createAdmin({ resources: [notes, jobs, regions, vans], db: database.db, authenticate: testAuthenticator, options: { roles } })
  })
  afterAll(async () => { await database?.close() })

  const as = (role: string) => ({ authorization: `Bearer ${signTestToken({ roles: [role] })}` })
  const ids = async (role: string) => {
    const response = await app.request('/api/v1/notes?order_by=id', { headers: as(role) })
    const body = await response.json()
    expect(response.status, JSON.stringify(body)).toBe(200)
    return (body.items as Array<{ id: number }>).map(({ id }) => id)
  }

  it('are read by who reads that parent, whatever the type of its key, and never with a key that is none', async () => {
    expect(await ids('reader')).toEqual([1, 3, 4, 6, 21])
    expect(await ids('drivers')).toEqual([6, 7])
    const get = async (id: number) => (await app.request(`/api/v1/notes/${id}`, { headers: as('reader') })).status
    expect([await get(1), await get(2), await get(11), await get(14)]).toEqual([200, 404, 404, 404])
  })
})
