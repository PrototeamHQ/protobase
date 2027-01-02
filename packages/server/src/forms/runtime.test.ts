import { describe, expect, it } from 'vitest'
import { Connect, Created, CreateCount, FieldInput, formPage, Image, Link, Show, Table, type LayoutNode } from '@protobase/layout'
import { defineRoles, f, formTemplate, resource, view, type FormSource, type FormTemplateInput } from '@protobase/schema'
import { memorySingleUse } from '../limits/testing/memory-single-use'
import { buildRegistry } from '../registry'
import { createFormsRuntime } from './runtime'

const requests = resource('contact_requests')
  .table('contact_requests')
  .fields({
    id: f.integer().readOnly(),
    name: f.text(),
    email: f.text(),
    message: f.text().optional(),
    topic: f.enum(['sales', 'support']).default('sales'),
    customer_id: f.relation('customers').optional(),
    attachment: f.file().optional(),
    secret_note: f.text().optional().sensitive(),
    iban: f.text().optional().encrypted(),
    extra: f.json().optional(),
    handled: f.boolean().optional(),
  })
  .primaryKey((r) => r.id)
const customers = resource('customers').table('customers').fields({ id: f.integer(), name: f.text() }).primaryKey((r) => r.id)
const registry = buildRegistry([requests, customers])
const allowed = ['name', 'email', 'message', 'topic', 'customer_id', 'attachment', 'secret_note', 'iban', 'extra', 'id']
const roles = defineRoles({ anonymous: [{ 'contact_requests.create': allowed }] })
const env = { PROTOBASE_SECRET: 'secret' }

const contact = (input: Partial<FormTemplateInput> & { fields?: string[] } = {}, name = 'contact') => {
  const { fields, ...rest } = input
  return formTemplate(name, { target: { resource: 'contact_requests', ...(fields && { fields }) }, access: 'public', thanks: 'Thanks!', ...rest }).model
}
const laidOut = (layout: LayoutNode) => ({ ...contact({ layout: layout as never }), layout: formPage(layout) as never })
const views = [view<typeof requests>('contact_requests').forRoles(['admin']).toModel(), view<typeof requests>('contact_requests').fields((r) => ({ name: r.name.label('Your name') })).toModel()]
const check = { models: Object.fromEntries(registry.entries.map((entry) => [entry.name, entry.model])), actions: () => new Set<string>(), functions: new Set<string>(), publicFunctions: new Set<string>() }

const runtime = (templates: Parameters<typeof createFormsRuntime>[0]['templates'], options: { views?: typeof views; limits?: typeof roles.limits; env?: Record<string, string>; secret?: string } = {}) => () =>
  createFormsRuntime({ registry, templates, views: options.views ?? views, check, limits: options.limits ?? roles.limits, env: options.env ?? env, used: memorySingleUse, ...(options.secret && { secret: options.secret }) })

describe('createFormsRuntime', () => {
  it('serves nothing and needs no secret without templates', () => {
    expect(runtime([], { env: {} })()).toBeUndefined()
  })

  it('starts with a source of forms about records only by their one key field', () => {
    const notes = resource('notes').table('notes').fields({ id: f.integer(), parent: f.relation('notes').optional() }).primaryKey((r) => r.id)
    const seats = resource('seats').table('seats').fields({ row: f.integer(), seat: f.integer() }).primaryKey((r) => [r.row, r.seat])
    const about = (among: Record<string, string>) => () => createFormsRuntime({ registry: buildRegistry([notes, seats]), templates: [], sources: [{ kind: 'form_source', about: among, find: async () => undefined }], views: [], check, limits: roles.limits, env, used: memorySingleUse })
    expect(about({ notes: 'id' })).not.toThrow()
    // A relation holds the key of another record than the one the form is opened on
    expect(about({ notes: 'parent' })).toThrow('the key of "notes" is "id", not "parent"')
    expect(about({ seats: 'row' })).toThrow('the key of "seats" is "row" and "seat", not "row"')
    expect(about({ bikes: 'id' })).toThrow('there is no resource "bikes"')
  })

  it('starts with one source of forms only, as a name has to mean one form', () => {
    const source = { kind: 'form_source' as const, find: async () => undefined }
    const from = (sources: FormSource[]) => () => createFormsRuntime({ registry, templates: [], sources, views: [], check, limits: roles.limits, env, used: memorySingleUse })
    expect(from([source])()!.source).toBe(source)
    expect(from([source, { ...source }])).toThrow('An app has one form source, and this one has 2')
  })

  it('serves a template with the view everyone gets and its fields as a tree', () => {
    const form = runtime([contact({ fields: ['name', 'email'] })])()!.forms.get('contact')!
    expect(form.fields).toEqual(['name', 'email'])
    expect(form.view.fields).toEqual({ name: { label: 'Your name' } })
    expect(form.tree).toEqual(formPage([FieldInput({ source: 'name' }), FieldInput({ source: 'email' })]))
  })

  it('shows nothing of a view for other roles, and the one for visitors first', () => {
    const named = (label: string) => view<typeof requests>('contact_requests').names({ singular: label, plural: label }).fields((r) => ({ name: r.name.label(label).help(label) }))
    const shown = (...given: typeof views) => runtime([contact({ fields: ['name', 'email'] })], { views: given })()!.forms.get('contact')!.view
    const staff = named('Lead, scored by sales').forRoles(['admin']).toModel()
    expect(shown(staff)).toEqual({ resource: 'contact_requests', fields: {}, filters: [], layout: [], actions: [] })
    expect(shown(staff, named('Yours').toModel(), named('Visitors').forRoles(['anonymous']).toModel())).toMatchObject({ names: { singular: 'Visitors' }, fields: { name: { label: 'Visitors', help: 'Visitors' } } })
  })

  it('asks for every field a visitor may set and can fill in, but those it omits', () => {
    expect(runtime([contact()])()!.forms.get('contact')!.fields).toEqual(['name', 'email', 'message', 'topic', 'iban'])
    expect(runtime([contact({ target: { resource: 'contact_requests', omit: ['topic', 'iban'] } })])()!.forms.get('contact')!.fields).toEqual(['name', 'email', 'message'])
    expect(runtime([contact({ target: { resource: 'contact_requests', omit: ['phone'] } })])).toThrow('it omits "phone", which does not exist on contact_requests')
  })

  it('needs a secret to sign the bot checks', () => {
    const templates = [contact({ fields: ['name', 'email'] })]
    expect(runtime(templates, { env: {} })).toThrow('set secret in protobase.config.ts, or PROTOBASE_FORMS_SECRET')
    expect(runtime(templates, { env: { PROTOBASE_FORMS_SECRET: 'secret' } })).not.toThrow()
    expect(runtime(templates, { env: {}, secret: 'the app secret' })).not.toThrow()
  })

  it('refuses fields a visitor cannot fill in', () => {
    const form = (fields: string[]) => runtime([contact({ fields })])
    expect(form(['name', 'email', 'id'])).toThrow('Form template "contact": field "id" is read-only')
    expect(form(['name', 'email', 'secret_note'])).toThrow('field "secret_note" is sensitive')
    expect(form(['name', 'email', 'iban'])).not.toThrow()
    expect(form(['name', 'email', 'customer_id'])).toThrow('field "customer_id" is a relation')
    expect(form(['name', 'email', 'attachment'])).toThrow('field "attachment" is a file field')
    expect(form(['name', 'email', 'extra'])).toThrow('field "extra" is json, which a form has no input for')
    expect(form(['name', 'email', 'phone'])).toThrow('field "phone" does not exist on contact_requests')
  })

  it('needs the anonymous role to create every field, and the form to give every field a create needs', () => {
    const form = contact({ fields: ['name', 'email', 'handled'] })
    expect(runtime([form])).toThrow(`the anonymous role does not create "handled": add it to { 'contact_requests.create': [...] }`)
    expect(runtime([form], { limits: [] })).toThrow(`the anonymous role must grant creating its fields: { 'contact_requests.create': ['name', 'email', 'handled'] }`)
    expect(runtime([contact()], { limits: [] })).toThrow(`{ 'contact_requests.create': ['name', 'email', 'message', 'topic', 'iban', 'handled'] }`)
    expect(runtime([contact({ fields: ['name', 'message'] })])).toThrow('it leaves out "email", which every create must give')
  })

  it('refuses a name two templates share, and a resource that does not exist', () => {
    expect(runtime([contact({ fields: ['name', 'email'] }), contact()])).toThrow('another form template has this name')
    expect(runtime([contact({ target: { resource: 'leads' } })])).toThrow('there is no resource "leads"')
  })

  it('asks for the fields its layout places, and refuses a layout a visitor cannot draw', () => {
    const email = FieldInput({ source: 'email' })
    const layout = (...extra: LayoutNode[]) => runtime([laidOut({ type: 'Box', props: {}, children: [email, FieldInput({ source: 'name' }), ...extra] })])
    expect(layout()()!.forms.get('contact')!.fields).toEqual(['email', 'name'])
    expect(layout(Show({ when: '@form.name != ""', children: FieldInput({ source: 'message' }) }))()!.forms.get('contact')!.fields).toEqual(['email', 'name', 'message'])
    expect(layout(FieldInput({ source: 'phone' }))).toThrow('"phone" is no field of contact_requests')
    // Its own records too, though their fields are the form's
    for (const resource of ['customers', 'contact_requests']) expect(layout(Table({ resource, columns: ['name'] } as never))).toThrow('<Table> is no block of a public form')
    expect(layout(CreateCount({ name: 'count', label: 'How many', max: 5 }))).toThrow('<CreateCount> is no block of a public form')
    expect(layout(Created({ title: 'Made', children: 'Made' }))).toThrow('<Created> is no block of a public form')
    expect(layout(Connect({ name: 'account', function: 'connect', label: 'Connect' } as never))).toThrow('<Connect> is no block of a public form')
    expect(layout(Link({ to: { kind: 'list', resource: 'contact_requests' }, children: 'All' } as never))).toThrow('<Link> leads into the app')
    expect(layout(Link({ href: 'https://example.com', children: 'Our terms' }))).not.toThrow()
    expect(layout(Image({ function: 'logo', alt: 'Logo' } as never))).toThrow('a function a visitor may not call')
    expect(layout({ type: 'Dial', props: {}, children: [], custom: true })).toThrow('<Dial> is a frame element, which a public form does not draw')
  })

  it('refuses a condition over who fills it in, whom a public form does not know', () => {
    const layout = (extra: LayoutNode) => runtime([laidOut({ type: 'Box', props: {}, children: [FieldInput({ source: 'name' }), FieldInput({ source: 'email' }), extra] })])
    const message = (props: object) => FieldInput({ source: 'message', ...props } as never)
    expect(layout(Show({ when: '@session.guest = true', children: message({}) }))).toThrow('Form template "contact": <Show>: when reads @session.guest, and a public form does not know who fills it in')
    expect(layout(message({ required: '@form.name = @user.id' }))).toThrow('<FieldInput>: required reads @user.id')
    expect(layout(message({ disabled: '@user.roles:"admin"' }))).toThrow('<FieldInput>: disabled reads @user.roles')
    expect(layout(message({ required: '@form.name = "@user.id"' }))).not.toThrow()
  })
})
