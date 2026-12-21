import { Kysely, DummyDriver, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from 'kysely'
import { describe, expect, it } from 'vitest'
import { CreatePage, FieldInput, Link, Page, RecordCard, Stat, Text, page } from '@protobase/layout'
import { f, resource, view, type BlockElementModel } from '@protobase/schema'
import { as, testAuthenticator } from '../../../test-support/server'
import { createAdmin } from './create-admin'

// Invoices whose memo only admins read, on a page that names it in props the pruner knows nothing of
const isAdmin = (ctx: { user?: { roles?: readonly string[] } }) => ctx.user?.roles?.includes('admin') ?? false
const invoices = resource('invoices')
  .table('invoices')
  .fields({ id: f.integer().readOnly().filterable().sortable(), number: f.text(), memo: f.text().access({ read: isAdmin }) })
  .primaryKey((r) => r.id)
const db = new Kysely<never>({ dialect: { createAdapter: () => new PostgresAdapter(), createDriver: () => new DummyDriver(), createIntrospector: (d) => new PostgresIntrospector(d), createQueryCompiler: () => new PostgresQueryCompiler() } })

const latest = page('latest', Page({ title: 'Latest', children: RecordCard({ resource: 'invoices', recordKey: '1', children: [Link({ href: 'https://example.test/notes/{{memo}}', children: 'Notes' }), Stat({ label: 'Number', value: '{{number}}' }), Text({ children: 'Invoice' })] }) }))

const servedPage = async (role: string) => {
  const app = createAdmin({ resources: [invoices], pages: [latest], db, authenticate: testAuthenticator })
  const body = await (await app.request('/api/meta', { headers: as(1, role) })).json()
  return JSON.stringify(body.pages.find((entry: { name: string }) => entry.name === 'latest'))
}

describe('the trees /meta serves', () => {
  it('name no field the caller may not read, in any prop, while the others keep their slots', async () => {
    const viewer = await servedPage('viewer')
    expect(viewer).not.toContain('{{memo}}')
    expect(viewer).toContain('{{number}}')
    // A link whose address names a field the caller may not read is left out, as a text naming one is
    expect(viewer).not.toContain('Notes')
    expect(await servedPage('admin')).toContain('{{memo}}')
  })

  it("name on a create page no answer of a field the caller may not give or read", async () => {
    const create = CreatePage({ children: [FieldInput({ source: 'number' }), FieldInput({ source: 'memo' }), Link({ href: 'https://example.test/{{@form.memo}}', children: 'Memo' }), Text({ children: 'Number {{@form.number}}' })] })
    const views = [view<typeof invoices>('invoices').createPage(create as unknown as BlockElementModel)]
    const app = createAdmin({ resources: [invoices], views, db, authenticate: testAuthenticator })
    const created = async (role: string) => JSON.stringify((await (await app.request('/api/meta', { headers: as(1, role) })).json()).views.find((entry: { resource: string }) => entry.resource === 'invoices').createPage)
    const viewer = await created('viewer')
    expect(viewer).not.toContain('memo')
    expect(viewer).toContain('{{@form.number}}')
    expect(await created('admin')).toContain('{{@form.memo}}')
  })
})
