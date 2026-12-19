import { Kysely } from 'kysely'
import { beforeAll, describe, expect, it } from 'vitest'
import { CreatePage, FieldInput, Section, Show, Text, tree } from '@protobase/layout'
import { f, l, resource, view } from '@protobase/schema'
import { createAdmin } from '../src/create-admin'
import { defineFunction } from '../src/index'
import { as, testAuthenticator } from '../../../test-support/server'
import { openSnapshotDb, type SnapshotDb } from '../../../test-support/sql-snapshot'

// Machines a manager creates, whose host only admins pick, and whose password the server makes up: the create form
// as a tree, the default one, and each caller's own

const isAdmin = (ctx: { user?: { roles?: readonly string[] } }) => ctx.user?.roles?.includes('admin') ?? false

const machines = resource('machines')
  .table('machines')
  .fields({
    id: f.integer().readOnly().filterable().sortable(),
    name: f.text(),
    os_type: f.enum(['linux', 'windows']).default('linux'),
    unattended: f.boolean(),
    host: f.text().access({ create: isAdmin }),
    password: f.text(),
  })
  .primaryKey((r) => r.id)

const WindowsOnly = tree('WindowsOnly', { needs: 'form', props: { children: 'elements' } }, ({ props }) => Show({ when: "@form.os_type = 'windows'", children: props.children }))

const form = CreatePage({
  defaults: 'machine_defaults',
  defaultsQuery: { os_type: '{{@form.os_type}}' },
  children: [
    Section({ title: 'The machine', children: [FieldInput({ source: 'name' }), FieldInput({ source: 'os_type' }), FieldInput({ source: 'host' })] }),
    WindowsOnly({ children: [FieldInput({ source: 'unattended' })] }),
    Show({ when: "@form.host = 'big'", children: Text({ children: 'A big host' }) }),
  ],
})

const functions = { machine_defaults: defineFunction(async () => Response.json({ password: 'made-up' })) }

// One database for every app: none of these tests query it.
let pg: SnapshotDb
beforeAll(async () => {
  pg = await openSnapshotDb('empty')
})
const db = () => new Kysely<any>({ dialect: pg.dialect })

const createPageFor = async (machinesView: ReturnType<typeof view<typeof machines>>, roles: string, language = 'en') => {
  const app = createAdmin({ resources: [machines], views: [machinesView], db: db(), authenticate: testAuthenticator, functions })
  const body = await (await app.request('/api/meta', { headers: { ...as(1, roles), 'accept-language': language } })).json()
  return body.views.find((entry: { resource: string }) => entry.resource === 'machines').createPage
}

describe('create pages', () => {
  it("serves the app's tree, its named trees expanded, with what an admin may create", async () => {
    const served = await createPageFor(view<typeof machines>('machines').createPage(form), 'admin')
    expect(served).toMatchObject({ type: 'CreatePage', props: { defaults: 'machine_defaults' } })
    expect(served.children[0].children.map((input: { props: { source: string } }) => input.props.source)).toEqual(['name', 'os_type', 'host'])
    expect(served.children[1]).toMatchObject({ type: 'Show', from: 'WindowsOnly', props: { when: "@form.os_type = 'windows'" } })
    expect(served.children[2]).toMatchObject({ type: 'Show', props: { when: "@form.host = 'big'" } })
  })

  it('leaves out a field the caller may not create, and what reads it', async () => {
    const served = await createPageFor(view<typeof machines>('machines').createPage(form), 'viewer')
    expect(served.children[0].children.map((input: { props: { source: string } }) => input.props.source)).toEqual(['name', 'os_type'])
    expect(served.children).toHaveLength(2)
  })

  it('gives a view without one the default form of the fields the caller may set, named in their language', async () => {
    const layout = view<typeof machines>('machines').layout((r) => [l.section('The machine', [r.name])])
    const sources = (served: { children: Array<{ props: { title: string }; children: Array<{ props: { source: string } }> }> }) => served.children.map((section) => [section.props.title, section.children.map((input) => input.props.source)])
    expect(sources(await createPageFor(layout, 'admin'))).toEqual([
      ['The machine', ['name']],
      ['Other fields', ['os_type', 'unattended', 'host', 'password']],
    ])
    expect(sources(await createPageFor(layout, 'viewer', 'nl-NL'))).toEqual([
      ['The machine', ['name']],
      ['Overige velden', ['os_type', 'unattended', 'password']],
    ])
    expect(await createPageFor(layout.createPage(CreatePage({ defaults: 'machine_defaults' })), 'viewer')).toMatchObject({ props: { defaults: 'machine_defaults' }, children: [{ type: 'Section' }, { type: 'Section' }] })
  })

  it('stops startup on a field a new record cannot take, and on a function that is not there', () => {
    const wrong = view<typeof machines>('machines').createPage(CreatePage({ defaults: 'nope', children: [FieldInput({ source: 'id' })] }))
    expect(() => createAdmin({ resources: [machines], views: [wrong], db: db(), authenticate: testAuthenticator, functions })).toThrow(
      /View "machines" createPage: <CreatePage> › <FieldInput source="id">: a new machines record takes no "id"[\s\S]*defaults: no function "nope"/,
    )
  })

  it('refuses a tree that is no CreatePage, and one beside a create page of its own', () => {
    expect(() => view<typeof machines>('machines').createPage(Section({ title: 'x' }))).toThrow('createPage takes a <CreatePage> tree, not <Section>')
    expect(() => view<typeof machines>('machines').create({ page: 'new-machine' }).createPage(form).toModel()).toThrow('.create({ page }) and .createPage(tree) both say')
  })
})
