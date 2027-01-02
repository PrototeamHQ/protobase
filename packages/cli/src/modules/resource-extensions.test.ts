import type { AppModule } from '@protobase/config'
import { createSections, Dialog, dialog, Input, tree } from '@protobase/layout'
import { extendResource, f, l, resource, view } from '@protobase/schema'
import { recordLayoutItems } from '@protobase/schema/internal'
import { createAdmin, defineServerPlugin } from '@protobase/server'
import { configExports } from '@protobase/server/config-exports'
import { Kysely, PostgresDialect } from 'kysely'
import { expect, it } from 'vitest'
import { mergeConfig } from '../config/merge-config'
import { projectFunctions, projectResources } from '../config/project-parts'
import type { ProjectFiles } from '../config/project-files'
import { composeModules } from './compose'
import '../../../../test-support/load-server'

const manifest = { package: 'fixtures', id: 'notes', export: 'notes', version: '1.0.0', protobase: '*', options: {} }
const notes: AppModule = { manifest, entry: 'file:///fixtures/notes/module.ts', options: {} }
const link: AppModule = {
  ...notes, entry: 'file:///fixtures/link/module.ts',
  manifest: { ...manifest, id: 'link', export: 'link', requirements: [{ module: 'notes', package: 'fixtures', range: '*', reason: 'Link to a note' }] },
}
const files = (exports: Record<string, unknown>): ProjectFiles => ({
  resources: async () => exports, functions: {}, module: () => undefined, folder: () => [], package: async () => ({}),
})
const allowed = () => 'id = 1'
const validate = () => undefined
const prepare = (values: object) => values
const rows = resource('notes').table('notes').fields({
  id: f.integer().filterable(), title: f.text().alias('heading'), hidden_column: null,
}).primaryKey((r) => r.id).access({ read: allowed }).validate(validate).prepare(prepare)
const notesView = view<typeof rows>('notes').names({ singular: 'Note', plural: 'Notes' })
  .actions((a) => [a.remove('remove', { label: 'Remove note' })])
const together = async (app: Record<string, unknown>, modules: Array<[AppModule, Record<string, unknown>]> = [[notes, { rows, notesView }]]) => {
  const sources = new Map(modules)
  return composeModules([{ config: { modules: [...sources.keys()] }, files: files(app), label: 'app' }], (module) => files(sources.get(module)!), '1.0.0', () => undefined)
}
const effective = async (...args: Parameters<typeof together>) => configExports(await projectResources(await together(...args)))

it('composes app and module fields before validating views and preserves the original resource and view', async () => {
  const noteSource = { rows, notesView, roleView: view('notes').forRoles(['reader']) }
  const linkSource = { linkFields: extendResource('notes', { fields: { link_name: f.text().optional() } }) }
  const app = {
    noteExtension: extendResource('notes', {
      fields: { reference: f.text().optional().access({ read: () => false }) },
      actions: (a) => [a.update('set_link_name', { label: 'Set link name', set: { link_name: 'Linked' } })],
      layout: (field) => [l.section('Reference', [field('reference')])],
    }),
  }
  const { resources: [resource], views: [defaultView, roleView] } = await effective(app, [[link, linkSource], [notes, noteSource]])
  expect(Object.keys(resource!.toModel().fields)).toEqual(['id', 'title', 'link_name', 'reference'])
  expect(resource!.recordSchema().safeParse({ id: 1, title: 'First', link_name: 'Linked', reference: 'R-10' })).toMatchObject({
    success: true, data: { id: 1, title: 'First', link_name: 'Linked', reference: 'R-10' },
  })
  expect(resource!.accessRules.read).toBe(allowed)
  expect(resource!.validators).toEqual([validate])
  expect(resource!.preparers).toEqual([prepare])
  expect(await resource!.fieldAccess().reference?.read?.({})).toBe(false)
  const model = defaultView!.toModel()
  expect(model.actions.map((action) => action.name)).toEqual(['remove', 'set_link_name'])
  expect(recordLayoutItems(resource!.toModel(), model, true, (name) => name)).toMatchObject([
    { title: 'details', fields: ['title', 'link_name'] },
    { title: 'Reference', fields: ['reference'] },
  ])
  expect(createSections(resource!.toModel(), model, { details: 'Details', otherFields: 'Other fields' })).toEqual([
    { title: 'Details', fields: ['id', 'title', 'link_name'] },
    { title: 'Reference', fields: ['reference'] },
  ])
  expect(roleView!.toModel().actions).toEqual([])
  expect(Object.keys(rows.toModel().fields)).toEqual(['id', 'title'])
  expect(notesView.toModel().actions.map((action) => action.name)).toEqual(['remove'])
})

it('lets a module extend a resource of a module it does not require only where its options name it', async () => {
  const unrelated: AppModule = { ...link, manifest: { ...link.manifest, requirements: [] } }
  const extension = { linkFields: extendResource('notes', { fields: { link_name: f.text().optional() } }) }
  const withModule = (module: AppModule) => effective({}, [[module, extension], [notes, { rows, notesView }]])
  await expect(withModule(unrelated)).rejects.toThrow('add "fixtures/notes" to the module\'s requirements')
  await expect(withModule({ ...unrelated, extends: ['tasks'] })).rejects.toThrow('add "fixtures/notes" to the module\'s requirements')
  const { resources: [extended] } = await withModule({ ...unrelated, extends: ['notes'] })
  expect(Object.keys(extended!.toModel().fields)).toContain('link_name')
})

it('adds columns to the list of the default view, before a column or last, and refuses what does not fit', async () => {
  const listed = view<typeof rows>('notes').list((r) => ({ columns: [r.id, r.title], sort: [[r.title, 'asc']] }))
  const columnsOf = async (options: { columns: string[]; columnsBefore?: string }, notesView: unknown = listed) => {
    const extension = extendResource('notes', {
      fields: { reference: f.text().optional(), author: f.text().optional() },
      columns: (field) => options.columns.map((name) => field(name as 'reference')),
      columnsBefore: options.columnsBefore,
    })
    return (await effective({ extension }, [[notes, { rows, notesView }]])).views[0]!.toModel().list
  }
  expect(await columnsOf({ columns: ['reference', 'author'], columnsBefore: 'title' })).toEqual({ columns: ['id', 'reference', 'author', 'title'], sort: [['title', 'asc']] })
  expect((await columnsOf({ columns: ['author'] }))!.columns).toEqual(['id', 'title', 'author'])
  await expect(columnsOf({ columns: ['title'] })).rejects.toThrow('column "title" must name a field added here')
  await expect(columnsOf({ columns: ['author'], columnsBefore: 'body' })).rejects.toThrow('columnsBefore names "body"')
  await expect(columnsOf({ columns: ['author', 'author'] })).rejects.toThrow('column "author"')
  await expect(effective({ extension: extendResource('notes', { columnsBefore: 'title' }) }, [[notes, { rows, notesView: listed }]])).rejects.toThrow('give columns too')
  await expect(columnsOf({ columns: ['author'] }, notesView)).rejects.toThrow('has no list to add columns to')
})

it('uses the same composition for a project with no modules', async () => {
  const { resources: [resource] } = await effective({
    rows,
    feature: extendResource('notes', { fields: { reference: f.text().optional() } }),
  }, [])
  expect(Object.keys(resource!.toModel().fields)).toEqual(['id', 'title', 'reference'])
})

it('reports missing targets, undeclared requirements, field conflicts and view errors together with their sources', async () => {
  const foreign = { ...link, manifest: { ...link.manifest, requirements: [] } }
  const moduleExports = {
    linkNotes: extendResource('notes', {
      fields: { external_id: f.text().column('external_reference').optional() },
      actions: (a) => [a.remove('link_remove', { label: 'Remove' })],
      layout: (field) => [l.section('Link', [field('typo_module')])],
    }),
  }
  const app = {
    missing: extendResource('missing', { fields: { label: f.text() } }),
    noView: extendResource('other', { actions: (a) => [a.remove('hide', { label: 'Hide' })] }),
    install: extendResource('notes', {
      fields: {
        id: f.text(), heading: f.text(), ignored: f.text().column('hidden_column'),
        external_id: f.text(), another: f.text().column('external_reference'),
        new_relation: f.relation('gone'),
      },
      actions: (a) => [
        a.remove('remove', { label: 'Delete' }), a.remove('link_remove', { label: 'Delete linked' }),
        a.update('rename', { label: 'Rename', set: { typo: 'Name' } }),
        a.create('new', { label: 'New', resource: 'other', values: { missing: '{{typo}}' } }),
      ],
      layout: (field) => [
        l.section('Link', [field('id')]),
        l.section('Attempted move', [field('title')]),
        l.related('Missing list', { resource: 'absent', field: 'notes_id' }),
        l.related('Missing foreign key', { resource: 'other', field: 'nope' }),
      ],
    }),
    other: resource('other').table('other').fields({ id: f.integer() }).primaryKey((r) => r.id),
  }
  const error = await effective(app, [[notes, { rows, notesView }], [foreign, moduleExports]]).catch((error: Error) => error.message)
  expect(typeof error).toBe('string')
  for (const message of [
    'module "fixtures/link", extension "linkNotes" of "notes": add "fixtures/notes" to the module\'s requirements',
    'app, extension "missing" of "missing": unknown resource "missing"',
    'app, extension "noView" of "other": unknown default view for "other"',
    'field "id": Field "id" is already declared by module "fixtures/notes"',
    'field "heading": Field "heading" is already declared by module "fixtures/notes"',
    'field "ignored": Column "hidden_column" is already declared by module "fixtures/notes"',
    'field "external_id": Field "external_id" is already declared by module "fixtures/link", extension "linkNotes"',
    'field "another": Column "external_reference" is already declared by module "fixtures/link", extension "linkNotes"',
    'field "new_relation": unknown resource "gone" in relation',
    'action "remove" is already declared by module "fixtures/notes"',
    'action "link_remove" is already declared by module "fixtures/link", extension "linkNotes"',
    'record section "Link" is already declared by module "fixtures/link", extension "linkNotes"',
    'section "Attempted move" names existing field "title"',
    'extension "linkNotes" of "notes": section "Link" names unknown field "typo_module"',
    'action "rename": sets unknown field "typo"',
    'action "new": it sets field "missing"',
    'related "Missing list": unknown resource "absent"',
    'related "Missing foreign key": unknown field "nope" on other',
  ]) expect(error).toContain(message)
})

it('refuses attempts to replace policies or reuse a physical column through a relation', async () => {
  await expect(effective({
    replace: extendResource('notes', {
      ...{ access: { read: () => true } },
      fields: { replace_id: f.relation('notes').columns(['id']) },
    }),
  })).rejects.toThrow(/unknown option "access"[\s\S]*Column "id" is already declared/)
})

it('adds record items to the standard page of a resource whose record page is another', async () => {
  const { resources: [resource], views: [composed] } = await effective({
    noteExtension: extendResource('notes', { fields: { parent_id: f.relation('notes').optional().filterable() }, layout: () => [l.related('Links', { resource: 'notes', field: 'parent_id', columns: ['title'] })] }),
  }, [[notes, { rows, notesView: notesView.record((r) => ({ surface: r.title })) }]])
  const model = composed!.toModel()
  expect(model).toMatchObject({ record: { surface: 'title' } })
  expect(recordLayoutItems(resource!.toModel(), model, true, (name) => name)).toContainEqual(expect.objectContaining({ kind: 'related', title: 'Links' }))
})

it('preserves the record items declared in a standard record page tree', async () => {
  const composed = await effective({
    add: extendResource('notes', { fields: { reference: f.text() }, layout: (field) => [l.section('Extra', [field('reference')])] }),
  }, [[notes, { rows, notesView: notesView.recordPage({
    type: 'RecordPage', props: {}, children: [
      { type: 'RecordMain', props: {}, children: [{ type: 'RecordSection', props: { title: 'Note', fields: ['title'] }, children: [] }] },
    ],
  }) }]])
  const model = composed.views[0]!.toModel()
  expect(model.layout).toMatchObject([{ title: 'Note', fields: ['title'] }, { title: 'Extra', fields: ['reference'] }])
  expect(model.recordPage?.children).toMatchObject([{ type: 'RecordMain', children: [] }])
})

it('reserves the stored columns of a relation even when its logical name differs', async () => {
  const withRelation = resource('notes').table('notes').fields({
    id: f.integer(),
    parent: f.relation('notes').columns(['parent_id']).optional(),
  }).primaryKey((r) => r.id)
  const app = {
    notes: withRelation,
    details: extendResource('notes', { fields: { parent_label: f.text().column('parent') } }),
  }
  expect((await effective(app, [])).resources[0]!.toModel().fields.parent_label?.column).toBe('parent')
  await expect(effective({
    ...app,
    duplicate: extendResource('notes', { fields: { duplicate: f.text().column('parent_id') } }),
  }, [])).rejects.toThrow('Column "parent_id" is already declared')
})

it('validates references to enabled framework resources even in Doctor’s app-only projection', async () => {
  const app = files({
    rows: rows.history(),
    notesView,
    linked: extendResource('notes', {
      fields: { workflow_id: f.relation('workflows').optional() },
      actions: (a) => [
        a.link('activity', { label: 'Activity', to: { kind: 'list', resource: 'record_history' } }),
        a.link('webhooks', { label: 'Webhooks', to: { kind: 'list', resource: 'webhook_subscriptions' } }),
      ],
    }),
  })
  const config = mergeConfig({ config: { workflows: {}, webhooks: {} }, files: app, label: 'app' })
  const projected = configExports(await projectResources(config, { builtIn: false }))
  expect(projected.resources.map((resource) => resource.toModel().name)).toEqual(['notes'])
  expect(projected.resources[0]!.toModel().fields.workflow_id?.relation?.resource).toBe('workflows')
  expect(projected.views[0]!.toModel().actions.map((action) => action.name)).toEqual(['remove', 'activity', 'webhooks'])

  const disabled = mergeConfig({ config: {}, files: app, label: 'app' })
  const error = await projectResources(disabled).catch((error: Error) => error.message)
  expect(error).toContain('unknown resource "workflows"')
  expect(error).toContain('"webhook_subscriptions"')
})

// Creating the server checks its config synchronously and never asks for a connection.
const checkComposedServer = async (config: ReturnType<typeof mergeConfig>, serverPlugins: Parameters<typeof createAdmin>[0]['serverPlugins'] = []) => {
  const db = new Kysely<never>({ dialect: new PostgresDialect({ pool: async () => { throw new Error('Config validation must not query Postgres') } }) })
  try {
    const exported = configExports(await projectResources(config))
    const functions = await projectFunctions(config)
    const admin = await createAdmin({ ...exported, db, functions, serverPlugins, authenticate: () => ({ user: { id: 'tester', roles: [] } }) })
    await admin.stopHolding()
  } finally {
    await db.destroy()
  }
}

it('accepts a flow input supplied by a named tree and checks it when building the server', async () => {
  const Reason = tree('ReasonInput', {}, Input({ name: 'reason', label: 'Reason' }))
  const flow = (input: string) => extendResource('notes', {
    actions: (a) => [a.flow('record_reason', {
      label: 'Record reason',
      steps: [{ dialog: 'reason' }, { call: 'record_reason', body: { reason: input } }],
    })],
  })
  const source = (input: string) => mergeConfig({
    config: { auth: {} },
    files: {
      ...files({ rows, notesView, reason: dialog('reason', Dialog({ title: 'Reason', children: [Reason({})] })), flow: flow(input) }),
      functions: { record_reason: async () => ({ default: () => new Response() }) },
    },
    label: 'app',
  })
  await expect(projectResources(source('{{@form.reason}}'))).resolves.toBeDefined()
  await expect(checkComposedServer(source('{{@form.reason}}'))).resolves.toBeUndefined()
  await expect(checkComposedServer(source('{{@form.typo}}'))).rejects.toThrow('"{{@form.typo}}" names no input')
})

it('resolves a module action’s call to an app function without app resource exports', async () => {
  const app = { ...files({}), resources: undefined, functions: { recalculate: async () => ({ default: () => new Response() }) } }
  const extended = {
    contribution: extendResource('notes', { actions: (a) => [a.flow('recalculate', { label: 'Recalculate', steps: [{ call: 'recalculate' }] })] }),
  }
  const config = await composeModules([{ config: { modules: [notes, link] }, files: app, label: 'app' }],
    (module) => files(module === notes ? { rows, notesView } : extended), '1.0.0', () => undefined)
  const { views } = configExports(await projectResources(config))
  expect(views[0]!.toModel().actions.map((action) => action.name)).toEqual(['remove', 'recalculate'])
})

it('lets the server validate a function supplied by a plugin', async () => {
  const source = mergeConfig({
    config: { serverPlugins: [{ package: 'fixture-plugin' }] },
    label: 'app',
    files: files({
      rows,
      notesView,
      extra: extendResource('notes', {
        actions: (a) => [a.flow('refresh', { label: 'Refresh', steps: [{ call: 'refresh' }] })],
      }),
    }),
  })
  const plugin = defineServerPlugin({ name: 'fixture-plugin', contribute: () => ({ functions: { refresh: () => new Response() } }) })
  await expect(checkComposedServer(source, [{ plugin, source: 'fixture-plugin' }])).resolves.toBeUndefined()
  await expect(checkComposedServer(source)).rejects.toThrow('no function "refresh"')
})

it('validates flow references to the reader field supplied by a members title', async () => {
  const members = resource('notes').table('notes').fields({ id: f.integer(), member_ids: f.json() }).primaryKey((r) => r.id)
  const list = view<typeof members>('notes').titleFrom('members', (r) => [r.member_ids])
  const title = list.toModel().titleFrom
  if (!title || !('reader' in title)) throw new Error('The members title needs a reader')
  const reader = title.reader
  const config = mergeConfig({
    config: {}, label: 'app',
    files: {
      ...files({
        members, list,
        extra: extendResource('notes', {
          actions: (a) => [a.flow('submit', { label: 'Submit', steps: [{ call: 'submit', body: { title: `{{${reader}}}` } }] })],
        }),
      }),
      functions: { submit: async () => ({ default: () => new Response() }) },
    },
  })
  expect(configExports(await projectResources(config)).views[0]!.toModel().actions.map((action) => action.name)).toEqual(['submit'])
})
