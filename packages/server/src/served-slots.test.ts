import { Kysely, DummyDriver, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from 'kysely'
import { describe, expect, it } from 'vitest'
import { Action, CreateCount, CreatePage, Created, Dialog, FieldInput, Image, Input, dialog, Link, Page, RecordCard, Text, page } from '@protobase/layout'
import { f, l, resource, view, type BlockElementModel } from '@protobase/schema'
import { as, testAuthenticator } from '../../../test-support/server'
import { createAdmin } from './create-admin'

// Invoices whose memo only admins read, on a page that names it in props the pruner knows nothing of
const isAdmin = (ctx: { user?: { roles?: readonly string[] } }) => ctx.user?.roles?.includes('admin') ?? false
const invoices = resource('invoices')
  .table('invoices')
  .fields({ id: f.integer().readOnly().filterable().sortable(), number: f.text(), memo: f.text().access({ read: isAdmin }) })
  .primaryKey((r) => r.id)
const db = new Kysely<never>({ dialect: { createAdapter: () => new PostgresAdapter(), createDriver: () => new DummyDriver(), createIntrospector: (d) => new PostgresIntrospector(d), createQueryCompiler: () => new PostgresQueryCompiler() } })

const latest = page('latest', Page({ title: 'Latest', children: RecordCard({ resource: 'invoices', recordKey: '1', children: [Link({ href: 'https://example.test/notes/{{memo}}', children: 'Notes' }), Image({ src: 'https://example.test/{{number}}.png', alt: '{{number}} {{memo}}' }), Text({ children: 'Invoice' })] }) }))

const servedPage = async (role: string) => {
  const app = createAdmin({ resources: [invoices], pages: [latest], db, authenticate: testAuthenticator })
  const body = await (await app.request('/api/meta', { headers: as(1, role) })).json()
  return JSON.stringify(body.pages.find((entry: { name: string }) => entry.name === 'latest'))
}

describe('the trees /meta serves', () => {
  it('name no field the caller may not read, in any prop, while the others keep their slots', async () => {
    const viewer = await servedPage('viewer')
    expect(viewer).not.toContain('{{memo}}')
    // The pruner reads no alt, so only the pass over every served tree empties what it names
    expect(viewer).toContain('"alt":"{{number}} "')
    // A link whose address names a field the caller may not read is left out, as a text naming one is
    expect(viewer).not.toContain('Notes')
    expect(await servedPage('admin')).toContain('{{memo}}')
  })

  it("lead to no page the caller's roles do not give them", async () => {
    const admins = page('console', Page({ title: 'Console', children: Text({ children: 'x' }) }), { roles: ['admin'] })
    const views = [view<typeof invoices>('invoices').actions((a) => [a.link('console', { label: 'Console', to: { kind: 'page', page: 'console' } }), a.link('latest', { label: 'Latest', to: { kind: 'page', page: 'latest' } })])]
    const app = createAdmin({ resources: [invoices], views, pages: [latest, admins], db, authenticate: testAuthenticator })
    const names = async (role: string) => (await (await app.request('/api/meta', { headers: as(1, role) })).json()).views.find((entry: { resource: string }) => entry.resource === 'invoices').actions.map((action: { name: string }) => action.name)
    expect(await names('viewer')).toEqual(['latest'])
    expect(await names('admin')).toEqual(['console', 'latest'])
  })

  it("refuse at startup an Action that names no input or call of its action", () => {
    const start = (submitDisabled: string) => () =>
      createAdmin({
        resources: [invoices],
        views: [view<typeof invoices>('invoices').actions((a) => [a.flow('lock', { label: 'Lock', steps: [{ dialog: 'ask' }] })]).layout((r) => [l.section('Invoice', [r.number]), l.blocks(Action({ name: 'lock', submitDisabled }) as unknown as BlockElementModel)])],
        dialogs: [dialog('ask', Dialog({ title: 'Ask', children: Input({ name: 'reason', label: 'Reason' }) }))],
        db,
        authenticate: testAuthenticator,
      })
    expect(start("@form.nope = 'x'")).toThrow('action "lock" asks no input "nope"')
    expect(start("@form.reason = 'x'")).not.toThrow()
  })

  it("name on a create page no answer of a field the caller may not give or read", async () => {
    const create = CreatePage({ submit: 'Create {{@form.number}} {{@form.memo}}', children: [FieldInput({ source: 'number' }), FieldInput({ source: 'memo' }), Link({ href: 'https://example.test/{{@form.memo}}', children: 'Memo' }), Text({ children: 'Number {{@form.number}}' })] })
    const views = [view<typeof invoices>('invoices').createPage(create as unknown as BlockElementModel)]
    const app = createAdmin({ resources: [invoices], views, db, authenticate: testAuthenticator })
    const created = async (role: string) => JSON.stringify((await (await app.request('/api/meta', { headers: as(1, role) })).json()).views.find((entry: { resource: string }) => entry.resource === 'invoices').createPage)
    const viewer = await created('viewer')
    expect(viewer).not.toContain('memo')
    expect(viewer).toContain('"submit":"Create {{@form.number}} "')
    expect(await created('admin')).toContain('{{@form.memo}}')
  })

  it('hold on a create page no condition or list of names that reads a field the caller may not give', async () => {
    const create = CreatePage({
      children: [
        FieldInput({ source: 'number', required: "@form.memo = 'x'", disabled: "@form.memo = 'y'", clears: ['memo', 'note'] }),
        FieldInput({ source: 'note', required: "@form.number = 'x'" }),
        FieldInput({ source: 'memo' }),
        CreateCount({ name: 'copies', max: 5, label: 'Copies', numbered: ['number', 'memo'] }),
        Created({ when: "@form.memo = 'x'", children: Text({ children: 'Made' }) }),
      ],
    })
    const written = resource('invoices')
      .table('invoices')
      .fields({ id: f.integer().readOnly().filterable().sortable(), number: f.text(), note: f.text(), memo: f.text().access({ read: isAdmin }) })
      .primaryKey((r) => r.id)
    const app = createAdmin({ resources: [written], views: [view('invoices').createPage(create as unknown as BlockElementModel)], db, authenticate: testAuthenticator })
    const created = async (role: string) => (await (await app.request('/api/meta', { headers: as(1, role) })).json()).views.find((entry: { resource: string }) => entry.resource === 'invoices').createPage
    const viewer = await created('viewer')
    expect(JSON.stringify(viewer)).not.toContain('memo')
    expect(viewer.children.map((child: { props: unknown }) => child.props)).toEqual([{ source: 'number', clears: ['note'] }, { source: 'note', required: "@form.number = 'x'" }, { name: 'copies', max: 5, label: 'Copies', numbered: ['number'] }])
    expect((await created('admin')).children).toHaveLength(5)
  })
})
