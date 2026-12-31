import { Kysely } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { defineRoles, f, resource } from '@protobase/schema'
import { signTestToken, testAuthenticator } from '../../../test-support/server'
import { openSnapshotDb } from '../../../test-support/sql-snapshot'
import { createAdmin } from '../src/create-admin'

// Records of no organization, opened to more people by the resource's own access rules: a catalog the platform keeps
// beside each organization's own products, and the orders that point at both.
const roles = defineRoles<'products' | 'orders' | 'notices'>({
  customer: ['products.read', 'products.update', 'products.delete', 'orders.read', 'orders.update', 'notices.read'],
  // Reads its own organization's products, not the catalog
  packer: ['products.read', 'orders.read'],
  // The rule opens the catalog, but nothing lets them read products at all
  stranger: ['orders.read'],
})
const products = resource('products')
  .table('products')
  .fields({ id: f.integer().readOnly().filterable().sortable(), organization_id: f.integer().optional().filterable(), name: f.text().filterable().sortable(), state: f.enum(['listed', 'draft']).filterable() })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
  .access({ readWithoutOrganization: (ctx) => (roles.is('packer')(ctx) ? false : 'state = "listed"') })
const orders = resource('orders')
  .table('orders')
  .fields({
    id: f.integer().readOnly().filterable().sortable(),
    organization_id: f.integer().readOnly().filterable(),
    product_id: f.relation('products').filterable(),
    product_name: f.text().lookup({ via: 'product_id', field: 'name' }).filterable(),
  })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
// The same table without the rule
const notices = resource('notices')
  .table('products')
  .fields({ id: f.integer().readOnly().filterable().sortable(), organization_id: f.integer().optional().filterable(), name: f.text() })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)

let db: Kysely<any>
let app: ReturnType<typeof createAdmin>
beforeAll(async () => {
  const pg = await openSnapshotDb('empty')
  await pg.exec(`
    create table products (id integer primary key, organization_id integer, name text not null, state text not null);
    create table orders (id integer primary key, organization_id integer not null, product_id integer not null);
    create index on products (organization_id); create index on products (name); create index on products (state);
    create index on orders (organization_id); create index on orders (product_id);
    insert into products values (1, null, 'Desk', 'listed'), (2, null, 'Secret desk', 'draft'), (3, 1, 'Acme chair', 'draft'), (4, 2, 'Globex lamp', 'listed');
    insert into orders values (10, 1, 1), (11, 1, 2), (12, 1, 3), (13, 1, 4), (14, 2, 1);`)
  db = new Kysely({ dialect: pg.dialect })
  app = createAdmin({ resources: [products, orders, notices], db, authenticate: testAuthenticator, options: { roles } })
})
afterAll(async () => { await db.destroy() })

const as = (role: string, tenant?: number) => ({ authorization: `Bearer ${signTestToken({ roles: [role], ...(tenant && { tenant }) })}` })
const status = async (path: string, headers: Record<string, string>, init: RequestInit = {}) => (await app.request(`/api/v1${path}`, { ...init, headers: { ...headers, 'content-type': 'application/json', 'if-match': '*' } })).status
const read = async (path: string, headers: Record<string, string>) => {
  const response = await app.request(`/api/v1${path}`, { headers })
  expect(response.status).toBe(200)
  return response.json()
}
type Row = Record<string, unknown> & { id: number; permissions: { update: boolean; delete: boolean } }
const rows = async (name: string, headers: Record<string, string>, filter?: string): Promise<Row[]> => (await read(`/${name}?order_by=id${filter ? `&filter=${encodeURIComponent(filter)}` : ''}`, headers)).items
const ids = async (name: string, headers: Record<string, string>, filter?: string) => (await rows(name, headers, filter)).map((row) => row.id)

const catalog = 1
const draft = 2
const ofAcme = 3
const ofGlobex = 4

describe('records of no organization, opened by an access rule', () => {
  it('lists them beside those of the open organization, as far as the rule keeps them, and never another organization\'s', async () => {
    expect(await ids('products', as('customer', 1))).toEqual([catalog, ofAcme])
    expect(await ids('products', as('customer', 2))).toEqual([catalog, ofGlobex])
    expect((await read('/products?count=exact&page_size=1', as('customer', 1))).total_size).toBe(2)
    expect((await read('/products:facets?field=organization_id', as('customer', 1))).facets.map((facet: { value: number | null }) => facet.value)).toEqual([1, null])
    expect(await ids('products', as('customer', 1), 'isNull(organization_id)')).toEqual([catalog])
    expect(await ids('products', as('customer', 1), 'state = "draft"')).toEqual([ofAcme])
  })

  it('opens one alone, and answers 404 for what the rule keeps out', async () => {
    expect((await read(`/products/${catalog}`, as('customer', 1))).name).toBe('Desk')
    for (const id of [draft, ofGlobex]) expect(await status(`/products/${id}`, as('customer', 1)), String(id)).toBe(404)
  })

  it('reads them for no one the rule does not name, nor who may not read the resource, nor on a resource without the rule', async () => {
    expect(await ids('products', as('packer', 1))).toEqual([ofAcme])
    expect(await status(`/products/${catalog}`, as('packer', 1))).toBe(404)
    expect(await status('/products', as('stranger', 1))).toBe(404)
    expect(await ids('notices', as('customer', 1))).toEqual([ofAcme])
    expect(await status(`/notices/${catalog}`, as('customer', 1))).toBe(404)
  })

  it('writes none of them, whatever the role may write in its own organization', async () => {
    const listed = await rows('products', as('customer', 1))
    expect(listed.map((row) => [row.id, row.permissions.update, row.permissions.delete])).toEqual([[catalog, false, false], [ofAcme, true, true]])
    expect(await status(`/products/${catalog}`, as('customer', 1), { method: 'PATCH', body: JSON.stringify({ name: 'Taken' }) })).toBe(404)
    expect(await status(`/products/${catalog}`, as('customer', 1), { method: 'DELETE' })).toBe(404)
    expect((await read(`/products/${catalog}`, as('customer', 1))).name).toBe('Desk')
  })

  it('shows their fields in the lookups, labels and related() terms of the records that link to them', async () => {
    const linked = await rows('orders', as('customer', 1))
    expect(linked.map((row) => [row.id, row.product_name])).toEqual([[10, 'Desk'], [11, null], [12, 'Acme chair'], [13, null]])
    expect(await ids('orders', as('customer', 1), 'product_name = "Desk"')).toEqual([10])
    expect(await ids('orders', as('customer', 1), 'related(product_id, products.id)')).toEqual([10, 12])
    expect((await read('/orders?order_by=id&labels=product_id.name', as('customer', 1))).labels).toEqual({ product_id: { 1: 'Desk', 3: 'Acme chair' } })
    expect((await rows('orders', as('packer', 1))).map((row) => row.product_name)).toEqual([null, null, 'Acme chair', null])
  })

  it('reads them alone for someone with no organization open, whom the rule must still name', async () => {
    const [found] = await rows('products', as('customer'))
    expect(await ids('products', as('customer'))).toEqual([catalog])
    expect(found!.permissions).toMatchObject({ update: false, delete: false })
    expect(await status(`/products/${catalog}`, as('customer'))).toBe(200)
    expect(await status(`/products/${ofAcme}`, as('customer'))).toBe(404)
    expect(await status('/products', as('packer'))).toBe(403)
  })
})

describe('the rule', () => {
  const start = (source: { access: (rules: never) => unknown }, rules: object) => () => createAdmin({ resources: [source.access(rules as never) as never], db, authenticate: testAuthenticator, options: { roles } })

  it('is refused at startup on a resource without a tenant', () => {
    const plain = resource('products').table('products').fields({ id: f.integer() }).primaryKey((r) => r.id)
    expect(start(plain as never, { readWithoutOrganization: () => true })).toThrow('readWithoutOrganization access rule but no .tenant()')
  })
})
