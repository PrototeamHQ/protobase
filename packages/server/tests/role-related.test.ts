import { Kysely } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { defineRoles, f, resource } from '@protobase/schema'
import { createAdmin } from '../src/index'
import { signTestToken, testAuthenticator } from '../../../test-support/server'
import { openSnapshotDb, type SnapshotDb } from '../../../test-support/sql-snapshot'

// A customer portal: a contact of a company signs in and reads that company's invoices, never a draft, and their lines.

const companies = resource('companies')
  .table('companies')
  .fields({ id: f.integer().filterable().sortable(), tenant_id: f.integer().readOnly(), name: f.text() })
  .primaryKey((r) => r.id)
  .tenant((r) => r.tenant_id)

const people = resource('people')
  .table('people')
  .fields({
    id: f.integer().filterable().sortable(),
    tenant_id: f.integer().readOnly(),
    company_id: f.relation('companies').optional().filterable(),
    user_id: f.text().optional(),
    left_at: f.timestamp().optional().readOnly(),
  })
  .primaryKey((r) => r.id)
  .tenant((r) => r.tenant_id)
  .softDelete((r) => r.left_at)

const invoices = resource('invoices')
  .table('invoices')
  .fields({
    id: f.integer().filterable().sortable(),
    tenant_id: f.integer().readOnly(),
    company_id: f.relation('companies').filterable(),
    company_name: f.text().lookup({ via: 'company_id', field: 'name' }),
    status: f.enum(['draft', 'sent']).filterable(),
    note: f.text().optional(),
  })
  .primaryKey((r) => r.id)
  .tenant((r) => r.tenant_id)

const lines = resource('lines')
  .table('lines')
  .fields({ id: f.integer().filterable().sortable(), tenant_id: f.integer().readOnly(), invoice_id: f.relation('invoices').filterable() })
  .primaryKey((r) => r.id)
  .tenant((r) => r.tenant_id)
  .parent((r) => r.invoice_id, 'read')

// Shared by every organization, each about one company
const notices = resource('notices')
  .table('notices')
  .fields({ id: f.integer().filterable().sortable(), company_id: f.relation('companies') })
  .primaryKey((r) => r.id)

const own = 'related(company_id, people.company_id, (user_id = @user.id))'
const roles = defineRoles<'companies' | 'invoices' | 'lines' | 'notices' | 'people'>({
  staff: ['*.read', '*.update'],
  customer: [
    { 'companies.read': { filter: 'related(id, people.company_id, (user_id = @user.id))' } },
    { 'invoices.read': { filter: `status != "draft" AND ${own}` } },
    { 'invoices.update': { fields: ['note'], filter: own } },
    'lines.read',
  ],
  // Whoever reads what no contact of theirs is at, such as a competitor check
  outsider: [{ 'invoices.read': { filter: `NOT ${own}` } }, { 'people.read': { filter: `NOT ${own}` } }, { 'notices.read': { filter: `NOT ${own}` } }],
  // An invoice of a company that also has a sent one, through two terms
  nested: [{ 'companies.read': { filter: 'related(id, people.company_id, (user_id = @user.id AND related(company_id, invoices.company_id, (status = "sent"))))' } }],
})

let pg: SnapshotDb
let db: Kysely<any>
let app: Awaited<ReturnType<typeof createAdmin>>
beforeAll(async () => {
  pg = await openSnapshotDb('empty')
  await pg.exec(`
    create table companies (id integer primary key, tenant_id integer not null, name text not null);
    create index on companies (tenant_id);
    create table people (id integer primary key, tenant_id integer not null, company_id integer references companies, user_id text, left_at timestamptz);
    create index on people (tenant_id);
    create index on people (user_id);
    create index on people (company_id);
    create table invoices (id integer primary key, tenant_id integer not null, company_id integer not null references companies, status text not null, note text);
    create index on invoices (tenant_id);
    create index on invoices (company_id);
    create index on invoices (status);
    create table lines (id integer primary key, tenant_id integer not null, invoice_id integer not null references invoices);
    create index on lines (tenant_id);
    create index on lines (invoice_id);
    create table notices (id integer primary key, company_id integer not null);
    create index on notices (company_id);
    insert into companies values (1, 1, 'Acme'), (2, 1, 'Bolt'), (3, 1, 'Crow'), (4, 2, 'Dune');
    insert into people values (1, 1, 1, 'ann', null), (2, 1, 2, 'ann', null), (3, 1, 2, 'bob', null),
      (4, 1, 3, 'bob', '2026-01-01'), (5, 2, 4, 'ann', null), (6, 1, null, 'ann', null);
    insert into invoices values (1, 1, 1, 'sent', null), (2, 1, 1, 'draft', null), (3, 1, 2, 'sent', null), (4, 1, 3, 'sent', null), (5, 2, 4, 'sent', null);
    insert into lines values (1, 1, 1), (2, 1, 2), (3, 1, 3), (4, 1, 4);
    insert into notices values (1, 1), (2, 3);
  `)
  db = new Kysely({ dialect: pg.dialect })
  app = await createAdmin({ resources: [companies, people, invoices, lines, notices], db, authenticate: testAuthenticator, options: { roles } })
})
afterAll(async () => { await db.destroy() })

const as = (sub: string, role: string, tenant: number | null = 1) => ({ authorization: `Bearer ${signTestToken({ sub, roles: [role], ...(tenant !== null && { tenant }) })}`, 'content-type': 'application/json' })
const ids = async (path: string, sub: string, role = 'customer', tenant: number | null = 1) => {
  const response = await app.request(`/api/v1${path}`, { headers: as(sub, role, tenant) })
  expect(response.status, await response.clone().text()).toBe(200)
  return ((await response.json()).items as { id: number }[]).map((item) => item.id)
}
const status = async (path: string, sub: string, init: RequestInit = {}) =>
  (await app.request(`/api/v1${path}`, { ...init, headers: { ...as(sub, 'customer'), 'if-match': '*' } })).status

describe('a role limited to records related to the person', () => {
  it("lists the invoices of every company the person is a contact of, but no drafts and no other organization's", async () => {
    expect(await ids('/invoices?order_by=id', 'ann')).toEqual([1, 3])
    expect(await ids('/companies?order_by=id', 'ann')).toEqual([1, 2])
    expect(await ids('/invoices?order_by=id', 'eve')).toEqual([])
  })

  it('leaves out a company whose contact was deleted', async () => {
    expect(await ids('/invoices?order_by=id', 'bob')).toEqual([3])
  })

  it('answers a get of anything else with 404', async () => {
    expect(await status('/invoices/1', 'ann')).toBe(200)
    for (const id of [2, 4, 5]) expect(await status(`/invoices/${id}`, 'ann')).toBe(404)
  })

  it('follows the invoice for its lines, and the company for its name', async () => {
    expect(await ids('/lines?order_by=id', 'ann')).toEqual([1, 3])
    const { items } = await (await app.request('/api/v1/invoices?order_by=id', { headers: as('ann', 'customer') })).json()
    expect(items.map((item: { company_name: string }) => item.company_name)).toEqual(['Acme', 'Bolt'])
  })

  it('counts and groups only those', async () => {
    const response = await app.request('/api/v1/invoices:facets?field=status', { headers: as('ann', 'customer') })
    expect(response.status, await response.clone().text()).toBe(200)
    expect((await response.json()).facets).toEqual([{ value: 'sent', count: 2 }])
  })

  it('limits a write the same way', async () => {
    const body = JSON.stringify({ note: 'Paid by card' })
    expect(await status('/invoices/1', 'ann', { method: 'PATCH', body })).toBe(200)
    expect(await status('/invoices/4', 'ann', { method: 'PATCH', body })).toBe(404)
  })

  it('negates and nests', async () => {
    expect(await ids('/invoices?order_by=id', 'bob', 'outsider')).toEqual([1, 2, 4])
    expect(await ids('/invoices?order_by=id', 'ann', 'outsider')).toEqual([4])
    expect(await ids('/companies?order_by=id', 'ann', 'nested')).toEqual([1, 2])
  })

  it('keeps a record without a company under NOT, whoever else is related', async () => {
    expect(await ids('/people?order_by=id', 'ann', 'outsider')).toEqual([6])
    expect(await ids('/people?order_by=id', 'eve', 'outsider')).toEqual([1, 2, 3, 6])
  })

  it('gives a person who works in no organization nothing, under NOT too', async () => {
    expect(await ids('/notices?order_by=id', 'ann', 'outsider')).toEqual([2])
    expect(await ids('/notices?order_by=id', 'ann', 'outsider', null)).toEqual([])
  })

  it('leaves a role without the limit as it was', async () => {
    expect(await ids('/invoices?order_by=id', 'ann', 'staff')).toEqual([1, 2, 3, 4])
  })
})
