import { Kysely } from 'kysely'
import { beforeAll, describe, expect, it } from 'vitest'
import { Field, FocusActions, FocusPage, FocusPanel, SearchPicker, Text, tree } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { createAdmin } from '../src/create-admin'
import { as, testAuthenticator } from '../../../test-support/server'
import { openSnapshotDb, type SnapshotDb } from '../../../test-support/sql-snapshot'

// A shop's orders reviewed on a focus page drawn from blocks: its lines picked in a panel, and its decision the view's
// own actions, one of which sets the margin only admins read

const isAdmin = (ctx: { user?: { roles?: readonly string[] } }) => ctx.user?.roles?.includes('admin') ?? false

const orders = resource('orders')
  .table('orders')
  .fields({
    id: f.integer().readOnly().filterable().sortable(),
    number: f.text(),
    status: f.enum(['open', 'shipped']).default('open'),
    margin: f.integer().access({ read: isAdmin, update: isAdmin }),
  })
  .primaryKey((r) => r.id)

const lines = resource('order_lines')
  .table('order_lines')
  .fields({ id: f.integer().readOnly().filterable().sortable(), order_id: f.integer().filterable(), product: f.text() })
  .primaryKey((r) => r.id)

const OrderHeading = tree('OrderHeading', { needs: 'record' }, Text({ children: 'Order {{number}}' }))

const review = FocusPage({
  label: 'Order {{number}}',
  children: [
    FocusActions({ names: ['ship', 'reprice'] }),
    OrderHeading({}),
    Field({ source: 'margin' }),
    FocusPanel({ name: 'lines', title: 'Lines', opener: 'mode', children: SearchPicker({ resource: 'order_lines', filter: 'order_id = {{@root.id}}', label: 'product' }) }),
  ],
})

const ordersView = (focus = review) =>
  view<typeof orders>('orders')
    .record({ focus: true, tree: focus })
    .actions((a) => [a.update('ship', { label: 'Ship', set: { status: 'shipped' } }), a.update('reprice', { label: 'Reprice', set: { margin: 0 } })])

// One database for every app: none of these tests query it.
let pg: SnapshotDb
beforeAll(async () => {
  pg = await openSnapshotDb('empty')
})
const db = () => new Kysely<any>({ dialect: pg.dialect })

const recordPageFor = async (roles: string) => {
  const app = createAdmin({ resources: [orders, lines], views: [ordersView()], db: db(), authenticate: testAuthenticator })
  const body = await (await app.request('/api/meta', { headers: as(1, roles) })).json()
  return body.views.find((entry: { resource: string }) => entry.resource === 'orders').record
}

describe('focus trees', () => {
  it('serves the tree with its named trees expanded and its reads planned', async () => {
    const page = await recordPageFor('admin')
    expect(page.focus).toBe(true)
    expect(page.tree.type).toBe('FocusPage')
    expect(page.tree.children[1]).toMatchObject({ type: 'Text', children: ['Order {{number}}'], from: 'OrderHeading' })
    expect(page.tree.children[0].props.names).toEqual(['ship', 'reprice'])
    expect(page.reads.reads.map((read: { resource: string }) => read.resource)).toEqual(['order_lines'])
  })

  it('names in the bar only the actions the caller may use, and leaves out what they may not read', async () => {
    const page = await recordPageFor('viewer')
    expect(page.tree.children[0].props.names).toEqual(['ship'])
    expect(JSON.stringify(page.tree)).not.toContain('"margin"')
  })

  it('stops startup on an action the view does not declare', () => {
    const wrong = FocusPage({ children: FocusActions({ names: ['launch'] }) })
    expect(() => createAdmin({ resources: [orders, lines], views: [ordersView(wrong)], db: db(), authenticate: testAuthenticator })).toThrow(`View "orders" focus tree: <FocusPage> › <FocusActions>: no action "launch" on orders`)
  })
})
