import { Kysely } from 'kysely'
import { beforeAll, describe, expect, it } from 'vitest'
import { Field, ListDisplay, ListFilters, ListHeader, ListPage, Page, RecordActions, RecordCard, RecordMain, RecordPage, RecordSection, RecordTitle, Show, Text, page, tree } from '@protobase/layout'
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

  it("serves a record page's items as the view's layout, and expands its named trees in the record", async () => {
    const Heading = tree('Heading', {}, [RecordTitle({}), RecordActions({})])
    const arranged = view<typeof orders>('orders').recordPage(RecordPage({ children: [Heading({}), RecordMain({ children: [RecordSection({ title: 'Order', fields: ['number', 'margin'] })] })] }))
    const app = createAdmin({ resources: [orders], views: [arranged], db: db(), authenticate: testAuthenticator })
    const served = async (roles: string) => (await (await app.request('/api/meta', { headers: as(1, roles) })).json()).views.find((entry: { resource: string }) => entry.resource === 'orders')
    const admin = await served('admin')
    expect(admin.recordPage.children).toEqual([
      { type: 'RecordTitle', props: {}, children: [], from: 'Heading' },
      { type: 'RecordActions', props: {}, children: [], from: 'Heading' },
      { type: 'RecordMain', props: {}, children: [] },
    ])
    expect(admin.layout[0]).toMatchObject({ kind: 'section', title: 'Order', fields: ['number', 'margin'] })
    // The items are pruned for each caller as the layout always is
    expect((await served('viewer')).layout[0]).toMatchObject({ kind: 'section', fields: ['number'] })
  })

  it('stops startup on two trees of one name', () => {
    const other = { ...tree('OrderSummary', {}, Text({ children: 'other' })).tree, file: '/app/config/other.tsx' }
    const use = { type: 'Component', props: { name: 'OrderSummary', props: {} }, children: [], tree: other }
    const twice = page('twice', Page({ title: 'Twice', children: [use] }))
    expect(() => createAdmin({ resources: [orders], views: [ordersView], pages: [twice], db: db(), authenticate: testAuthenticator })).toThrow(/Two named trees are called "OrderSummary": one in \/app\/config\/other\.tsx, one in .*named-trees\.test\.ts/)
  })
})
