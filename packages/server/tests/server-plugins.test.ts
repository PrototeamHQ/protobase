import { Kysely } from 'kysely'
import { beforeAll, describe, expect, it } from 'vitest'
import { Field, Page, RecordCard, Show, Text, page, tree } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { createAdmin } from '../src/create-admin'
import { defineServerPlugin } from '../src/plugins/server/server-plugin'
import { as, testAuthenticator } from '../../../test-support/server'
import { openSnapshotDb, type SnapshotDb } from '../../../test-support/sql-snapshot'

// A shop's orders, whose margin only admins read, and a plugin that adds a review page with a named tree of its own, an
// action, a field hint, a reader field over the margin and a function: all checked and pruned per caller as the app's own.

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

const ordersView = view<typeof orders>('orders')

const ReviewLine = tree('ReviewLine', { needs: 'record' }, [Text({ children: 'Order {{number}}' }), Show({ when: "status = 'open'", children: Field({ source: 'margin' }) })])

const reviewTools = defineServerPlugin({
  name: 'review-tools',
  contribute: () => ({
    pages: [page('review', Page({ title: 'Review', children: RecordCard({ resource: 'orders', children: ReviewLine({}) }) }))],
    actions: { orders: (a) => [a.update('ship', { label: 'Ship', set: { status: 'shipped' } })] },
    fields: { orders: { number: { label: 'Order number' } } },
    readerFields: { orders: { is_big: { field: f.boolean(), reads: ['margin'], compute: (records) => records.map((record) => (record.margin as number) > 100) } } },
    functions: { 'review-ping': () => new Response('pong') },
  }),
})

// One database for every app: none of these tests query it.
let pg: SnapshotDb
beforeAll(async () => {
  pg = await openSnapshotDb('empty')
})
const db = () => new Kysely<any>({ dialect: pg.dialect })

const app = () => createAdmin({ resources: [orders], views: [ordersView], db: db(), authenticate: testAuthenticator, serverPlugins: [{ plugin: reviewTools, source: '@acme/review-tools' }] })
const metaFor = async (roles: string) => (await app().request('/api/meta', { headers: as(1, roles) })).json()

describe('a server plugin', () => {
  it("serves what it adds in /meta as the app's own, its named trees expanded", async () => {
    const body = await metaFor('admin')
    expect(body.pages.map((entry: { name: string }) => entry.name)).toContain('review')
    const card = body.pages.find((entry: { name: string }) => entry.name === 'review').tree.children[0]
    expect(card.children).toEqual([
      { type: 'Text', props: {}, children: ['Order {{number}}'], from: 'ReviewLine' },
      { type: 'Show', props: { when: "status = 'open'" }, children: [{ type: 'Field', props: { source: 'margin' }, children: [] }], from: 'ReviewLine' },
    ])
    const ordersModel = body.views.find((entry: { resource: string }) => entry.resource === 'orders')
    expect(ordersModel.actions.map((action: { name: string }) => action.name)).toEqual(['ship'])
    expect(ordersModel.fields.number).toMatchObject({ label: 'Order number' })
    expect(body.resources.find((model: { name: string }) => model.name === 'orders').fields.is_big).toMatchObject({ type: 'boolean', readOnly: true, reader: { reads: ['margin'] } })
  })

  it('is pruned for each caller as the app is: no field or reader field they may not read', async () => {
    const body = await metaFor('viewer')
    const card = body.pages.find((entry: { name: string }) => entry.name === 'review').tree.children[0]
    expect(card.children[1]).toEqual({ type: 'Show', props: { when: "status = 'open'" }, children: [], from: 'ReviewLine' })
    expect(body.resources.find((model: { name: string }) => model.name === 'orders').fields).not.toHaveProperty('is_big')
  })

  it('serves its functions beside the app\'s', async () => {
    const response = await app().request('/api/functions/review-ping', { headers: as(1, 'admin') })
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('pong')
  })

  it("stops startup on what it adds that the app's own checks refuse", () => {
    const broken = defineServerPlugin({ name: 'broken', contribute: () => ({ pages: [page('broken', Page({ title: 'Broken', children: RecordCard({ resource: 'orders', children: Field({ source: 'weight' }) }) }))] }) })
    expect(() => createAdmin({ resources: [orders], views: [ordersView], db: db(), authenticate: testAuthenticator, serverPlugins: [{ plugin: broken, source: '@acme/broken' }] })).toThrow(/weight/)
  })
})
