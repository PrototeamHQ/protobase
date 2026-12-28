import type { AppModule } from '@protobase/config'
import { createSections } from '@protobase/layout'
import { extendResource, f, l, resource, view } from '@protobase/schema'
import { recordLayoutItems } from '@protobase/schema/internal'
import { configExports } from '@protobase/server/config-exports'
import { expect, it } from 'vitest'
import { projectResources } from '../config/project-parts'
import type { ProjectFiles } from '../config/project-files'
import { composeModules } from './compose'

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
