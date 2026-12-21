import { Kysely } from 'kysely'
import { beforeAll, describe, expect, it } from 'vitest'
import { Column, Field, Stat, ListDisplay, ListFilters, ListHeader, ListPage, Page, RecordActions, RecordCard, RecordMain, RecordNotices, RecordPage, RecordSection, RecordTitle, SaveControls, Show, Text, page, tree } from '@protobase/layout'

// The blocks a record page arranged by hand keeps, which its edit is saved and said through
const saving = [RecordNotices({}), SaveControls({})]
import { f, l, resource, view } from '@protobase/schema'
import { createAdmin } from '../src/create-admin'
import { as, testAuthenticator } from '../../../test-support/server'
import { openSnapshotDb, type SnapshotDb } from '../../../test-support/sql-snapshot'

// A shop's orders, whose margin only admins read, and the app's own summary of one, a named tree used on a page and
// on the order's record page

const isAdmin = (ctx: { user?: { roles?: readonly string[] } }) => ctx.user?.roles?.includes('admin') ?? false

const orders = resource('orders')
  .table('orders')
  .fields({
    id: f.integer().readOnly().filterable().sortable(),
    number: f.text(),
    status: f.enum(['open', 'shipped']).default('open'),
    margin: f.integer().access({ read: isAdmin }),
  })
  .primaryKey((r) => r.id)

const OrderSummary = tree('OrderSummary', { needs: 'record', fields: ['status'], props: { heading: 'text' } }, ({ props }) => [
  Text({ children: `${props.heading} {{number}}` }),
  Show({ when: "status = 'open'", children: Field({ source: 'margin' }) }),
])

const ordersView = view<typeof orders>('orders').layout((r) => [l.section('Order', [r.number]), l.blocks(OrderSummary({ heading: 'Order' }))])
const overview = page('overview', Page({ title: 'Overview', children: RecordCard({ resource: 'orders', children: OrderSummary({ heading: 'Latest' }) }) }))

// One database for every app: none of these tests query it.
let pg: SnapshotDb
beforeAll(async () => {
  pg = await openSnapshotDb('empty')
})
const db = () => new Kysely<any>({ dialect: pg.dialect })

const metaFor = async (roles: string) => {
  const app = createAdmin({ resources: [orders], views: [ordersView], pages: [overview], db: db(), authenticate: testAuthenticator })
  return (await app.request('/api/meta', { headers: as(1, roles) })).json()
}

describe('named trees', () => {
  it('serves their bodies in place of their uses, marked with their names', async () => {
    const body = await metaFor('admin')
    const card = body.pages[0].tree.children[0]
    expect(card.children).toEqual([
      { type: 'Text', props: {}, children: ['Latest {{number}}'], from: 'OrderSummary' },
      { type: 'Show', props: { when: "status = 'open'" }, children: [{ type: 'Field', props: { source: 'margin' }, children: [] }], from: 'OrderSummary' },
    ])
    const blocks = body.views.find((entry: { resource: string }) => entry.resource === 'orders').layout[1]
    expect(blocks.tree).toMatchObject({ type: 'Box', children: [{ type: 'Text', children: ['Order {{number}}'] }, { type: 'Show' }] })
    expect(JSON.stringify(body)).not.toContain('"Component"')
  })

  it("prunes what a body reads that the caller may not, as for the app's own blocks", async () => {
    const body = await metaFor('viewer')
    expect(body.pages[0].tree.children[0].children).toEqual([
      { type: 'Text', props: {}, children: ['Latest {{number}}'], from: 'OrderSummary' },
      { type: 'Show', props: { when: "status = 'open'" }, children: [], from: 'OrderSummary' },
    ])
  })

  it('stops startup naming the use that does not fit where it sits', () => {
    const misplaced = page('home', Page({ title: 'Home', children: OrderSummary({ heading: 'x' }) }))
    expect(() => createAdmin({ resources: [orders], pages: [misplaced], db: db(), authenticate: testAuthenticator })).toThrow('Page "home": <Page> › <OrderSummary>: OrderSummary needs a record around it')
  })

  it("expands a list page's named trees in the page", async () => {
    const Toolbar = tree('Toolbar', {}, [ListHeader({}), ListFilters({})])
    const arranged = view<typeof orders>('orders').listPage(ListPage({ children: [Toolbar({}), ListDisplay({})] }))
    const app = createAdmin({ resources: [orders], views: [arranged], db: db(), authenticate: testAuthenticator })
    const body = await (await app.request('/api/meta', { headers: as(1, 'admin') })).json()
    expect(body.views.find((entry: { resource: string }) => entry.resource === 'orders').listPage).toEqual({
      type: 'ListPage',
      props: {},
      children: [
        { type: 'ListHeader', props: {}, children: [], from: 'Toolbar' },
        { type: 'ListFilters', props: {}, children: [], from: 'Toolbar' },
        { type: 'ListDisplay', props: {}, children: [] },
      ],
    })
  })

  it('stops startup on a record page whose text names a field the resource does not have', () => {
    const wrong = view<typeof orders>('orders').recordPage(RecordPage({ children: [Text({ children: 'Order {{nubmer}}' }), RecordMain({ children: [RecordSection({ title: 'Order', fields: ['number'] })] }), ...saving] }))
    expect(() => createAdmin({ resources: [orders], views: [wrong], db: db(), authenticate: testAuthenticator })).toThrow(/The record pages do not fit:[\s\S]*nubmer/)
  })

  it('stops startup on a list page that does not fit', () => {
    const misplaced = view<typeof orders>('orders').listPage(ListPage({ children: [Stat({ label: 'Open' })] }))
    expect(() => createAdmin({ resources: [orders], views: [misplaced], db: db(), authenticate: testAuthenticator })).toThrow(/The list pages do not fit:[\s\S]*View "orders" listPage/)
  })

  it("serves a record page's items as the view's layout, and expands its named trees in the record", async () => {
    const Heading = tree('Heading', {}, [RecordTitle({}), RecordActions({})])
    const arranged = view<typeof orders>('orders').recordPage(RecordPage({ children: [Heading({}), RecordMain({ children: [RecordSection({ title: 'Order', fields: ['number', 'margin'] })] }), ...saving] }))
    const app = createAdmin({ resources: [orders], views: [arranged], db: db(), authenticate: testAuthenticator })
    const served = async (roles: string) => (await (await app.request('/api/meta', { headers: as(1, roles) })).json()).views.find((entry: { resource: string }) => entry.resource === 'orders')
    const admin = await served('admin')
    expect(admin.recordPage.children).toEqual([
      { type: 'RecordTitle', props: {}, children: [], from: 'Heading' },
      { type: 'RecordActions', props: {}, children: [], from: 'Heading' },
      { type: 'RecordMain', props: {}, children: [] },
      { type: 'RecordNotices', props: {}, children: [] },
      { type: 'SaveControls', props: {}, children: [] },
    ])
    expect(admin.layout[0]).toMatchObject({ kind: 'section', title: 'Order', fields: ['number', 'margin'] })
    // The items are pruned for each caller as the layout always is
    expect((await served('viewer')).layout[0]).toMatchObject({ kind: 'section', fields: ['number'] })
  })

  it('prunes a record page tree for each caller, so no hidden field its blocks name reaches them', async () => {
    const arranged = view<typeof orders>('orders').recordPage(RecordPage({ children: [Text({ children: 'Margin {{margin}}' }), RecordMain({ children: [RecordSection({ title: 'Order', fields: ['number'] })] }), ...saving] }))
    const app = createAdmin({ resources: [orders], views: [arranged], db: db(), authenticate: testAuthenticator })
    const served = async (roles: string) => (await (await app.request('/api/meta', { headers: as(1, roles) })).json()).views.find((entry: { resource: string }) => entry.resource === 'orders')
    expect(JSON.stringify((await served('admin')).recordPage)).toContain('margin')
    expect(JSON.stringify((await served('viewer')).recordPage)).not.toContain('margin')
  })

  it('prunes a card tree for each caller, so no hidden field a card names reaches them', async () => {
    const withCard = view<typeof orders>('orders').list((r, d) => ({ columns: [r.number], displays: [d.cards({ title: r.number }, { card: Column({ children: [Field({ source: 'number' }), Field({ source: 'margin' }), Text({ children: 'Margin {{margin}}' })] }) })] }))
    const app = createAdmin({ resources: [orders], views: [withCard], db: db(), authenticate: testAuthenticator })
    const body = await (await app.request('/api/meta', { headers: as(1, 'viewer') })).json()
    expect(JSON.stringify(body)).not.toContain('margin')
  })

  it("expands a named tree in a card tree, in the card's record", () => {
    const Number = tree('Number', { needs: 'record', fields: ['number'] }, Field({ source: 'number' }))
    const withCard = view<typeof orders>('orders').list((r, d) => ({ columns: [r.number], displays: [d.cards({ title: r.number }, { card: Number({}) })] }))
    expect(() => createAdmin({ resources: [orders], views: [withCard], db: db(), authenticate: testAuthenticator })).not.toThrow()
  })

  it('stops startup on a card tree that names a field its resource does not have', () => {
    const wrong = view<typeof orders>('orders').list((r, d) => ({ columns: [r.number], displays: [d.cards({ title: r.number }, { card: Field({ source: 'nope' }) })] }))
    expect(() => createAdmin({ resources: [orders], views: [wrong], db: db(), authenticate: testAuthenticator })).toThrow(/The card trees do not match the resources:[\s\S]*display "cards" card/)
  })

  it('stops startup on two trees of one name', () => {
    const other = { ...tree('OrderSummary', {}, Text({ children: 'other' })).tree, file: '/app/config/other.tsx' }
    const use = { type: 'Component', props: { name: 'OrderSummary', props: {} }, children: [], tree: other }
    const twice = page('twice', Page({ title: 'Twice', children: [use] }))
    expect(() => createAdmin({ resources: [orders], views: [ordersView], pages: [twice], db: db(), authenticate: testAuthenticator })).toThrow(/Two named trees are called "OrderSummary": one in \/app\/config\/other\.tsx, one in .*named-trees\.test\.ts/)
  })
})
