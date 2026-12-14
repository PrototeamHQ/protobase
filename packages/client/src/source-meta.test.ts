import { describe, expect, it } from 'vitest'
import { Dialog, Field, Input, Link, RecordCard, compileReadPlan, type LayoutNode } from '@protobase/layout'
import { f, l, resource, view, type ActionModel, type ResourceModel } from '@protobase/schema'
import { sourceMeta } from './source-meta'
import type { Meta } from './types'

const customers = resource('customers').table('customers').fields({ id: f.integer().readOnly(), name: f.text() }).primaryKey((r) => r.id)
const agents = resource('agents').table('agents').fields({ id: f.integer().readOnly(), name: f.text() }).primaryKey((r) => r.id)
const tickets = resource('tickets')
  .table('tickets')
  .fields({ id: f.integer().readOnly(), title: f.text(), customer_id: f.relation('customers'), agent_id: f.relation('agents') })
  .primaryKey((r) => r.id)
const notes = resource('notes').table('notes').fields({ id: f.integer().readOnly(), ticket_id: f.relation('tickets').filterable(), agent_id: f.relation('agents'), body: f.text() }).primaryKey((r) => r.id)

const ticketsView = view<typeof tickets>('tickets')
  .layout((r) => [
    l.section('Ticket', [r.title, r.customer_id]),
    l.related('Notes', { resource: 'notes', field: 'ticket_id', columns: ['body', 'agent_id.name'] }),
    l.related('Same customer', { resource: 'customers', field: 'id' }),
    l.group('More', [l.related('Elsewhere', { resource: 'customers', field: 'id' })], { collapsed: true }),
    l.group('Notes again', [l.related('Notes too', { resource: 'notes', field: 'ticket_id', button: { label: 'Agent', to: { kind: 'record', resource: 'agents', key: '{{agent_id}}' } } })]),
    l.tab('Gone', [l.related('Elsewhere too', { resource: 'customers', field: 'id' })]),
    l.tab('Kept', [l.related('Notes in a tab', { resource: 'notes', field: 'ticket_id', button: { label: 'Ticket', to: { kind: 'record', resource: 'tickets', key: '{{ticket_id}}' } } }), l.related('Elsewhere in a tab', { resource: 'customers', field: 'id' })]),
  ])
  .actions((a) => [
    a.link('notes', { label: 'Notes', to: { kind: 'list', resource: 'notes', filter: 'ticket_id = {{id}}' } }),
    a.link('customer', { label: 'Customer', to: { kind: 'record', resource: 'customers', key: '{{customer_id}}' } }),
    a.link('home', { label: 'Home', to: { kind: 'page', page: 'overview' } }),
    a.link('web', { label: 'Web', href: 'https://desk.example.com/t/{{id}}' }),
    a.update('close', { label: 'Close', set: { title: 'closed' } }),
  ])

const allowed = { read: true, create: true, update: true, delete: false, conditional: [] }

// The desk serves customers, agents, tickets and notes; the shop draws only tickets and notes from it.
const deskMeta: Meta = {
  appName: 'Service desk',
  resources: [customers, agents, tickets, notes].map((entry) => entry.toModel()),
  views: [ticketsView.toModel()],
  permissions: { tickets: allowed, notes: allowed, customers: allowed },
}
const desk = { url: 'https://desk.example.com/api/v1', label: 'Service desk', resources: ['tickets', 'notes', 'macros'] }

describe('sourceMeta', () => {
  const drawn = sourceMeta(deskMeta, desk)

  it("keeps the documents of the resources the app draws, and no other's", () => {
    const pdf = { name: 'pdf', type: 'application/pdf', extension: 'pdf' }
    expect(drawn.documents).toBeUndefined()
    expect(sourceMeta({ ...deskMeta, documents: { tickets: [pdf], customers: [pdf] } }, desk).documents).toEqual({ tickets: [pdf] })
  })

  it('keeps the resources the source lists that the user may see there, with their views and permissions', () => {
    expect(drawn.resources.map((model) => model.name)).toEqual(['tickets', 'notes'])
    expect(drawn.views.map((entry) => entry.resource)).toEqual(['tickets'])
    expect(drawn.permissions).toEqual({ tickets: allowed, notes: allowed })
  })

  it('shows the key of a relation to a resource it does not draw, and keeps one within the source', () => {
    const [ticketsModel, notesModel] = drawn.resources
    expect(ticketsModel!.fields.customer_id).not.toHaveProperty('relation')
    expect(ticketsModel!.fields.customer_id!.type).toBe('relation')
    expect(notesModel!.fields.ticket_id!.relation).toEqual({ resource: 'tickets', columns: ['ticket_id'] })
  })

  it('leaves out related records, columns, row buttons and links that lead out of the source', () => {
    const [ticketsView] = drawn.views
    expect(ticketsView!.layout).toEqual([
      { kind: 'section', title: 'Ticket', fields: ['title', 'customer_id'] },
      { kind: 'related', title: 'Notes', resource: 'notes', field: 'ticket_id', columns: ['body'] },
      { kind: 'group', title: 'Notes again', items: [{ kind: 'related', title: 'Notes too', resource: 'notes', field: 'ticket_id' }] },
      { kind: 'tab', title: 'Kept', items: [{ kind: 'related', title: 'Notes in a tab', resource: 'notes', field: 'ticket_id', button: { label: 'Ticket', to: { kind: 'record', resource: 'tickets', key: '{{ticket_id}}' } } }] },
    ])
    expect(ticketsView!.actions.map((action) => action.name)).toEqual(['notes', 'web', 'close'])
  })

  it("carries the dialogs its views' flows open, with the source's texts", () => {
    const send = { name: 'send', label: 'Send', bulk: false, run: { kind: 'flow' as const, steps: [{ dialog: 'reply' }] } }
    const tree = { type: 'Dialog', props: { title: 'Reply' }, children: [] }
    const dialogs = [
      { name: 'reply', resource: 'tickets', tree },
      { name: 'unused', resource: 'tickets', tree },
      { name: 'reply', resource: 'customers', tree },
    ]
    const texts = { locale: 'en', messages: { 'reply.title': 'Reply' } }
    const withFlow = { ...deskMeta, views: deskMeta.views.map((entry) => ({ ...entry, actions: [...entry.actions, send] })), dialogs, texts } as Meta
    const carried = sourceMeta(withFlow, desk)
    expect(carried.dialogs.map(({ name, resource, tree }) => ({ name, resource, tree }))).toEqual([{ name: 'reply', resource: 'tickets', tree }])
    expect(carried.texts).toEqual(texts)
  })

  describe("a dialog's reads", () => {
    const models = Object.fromEntries(deskMeta.resources.map((model) => [model.name, model])) as Record<string, ResourceModel>
    // The customer the ticket is for, which the desk serves but the shop does not draw from it: the shop has customers
    // of its own, so a read of it would show the shop's customer with that key
    const customerCard = (children: LayoutNode[]) => RecordCard({ resource: 'customers', recordKey: '{{customer_id}}', children } as never)
    const served = (name: string, tree: LayoutNode) => ({ name, resource: 'tickets', tree, reads: compileReadPlan(tree, { models, root: 'tickets' }).plan })
    const flow = (name: string, body: Record<string, unknown>): ActionModel => ({ name, label: name, bulk: false, run: { kind: 'flow', steps: [{ dialog: name }, { call: `${name}-ticket`, body }] } })
    const reply = Dialog({ title: 'Reply', children: [Field({ source: 'title' }), customerCard([Field({ source: 'name' })]), Link({ to: { kind: 'record', resource: 'customers', key: '{{customer_id}}' }, children: 'Customer' }), Input({ name: 'body', label: 'Body' })] })
    const assign = Dialog({ title: 'Assign', children: [customerCard([Input({ name: 'owner', label: 'Owner' })])] })
    const withDialogs = {
      ...deskMeta,
      views: deskMeta.views.map((entry) => ({ ...entry, actions: [...entry.actions, flow('reply', { body: '{{@form.body}}' }), flow('assign', { owner: '{{@form.owner}}' })] })),
      dialogs: [served('reply', reply), served('assign', assign)],
    } as Meta
    const carried = sourceMeta(withDialogs, desk)

    it('leave out what reads a resource the app does not draw from the source, and are planned again without it', () => {
      const [kept] = carried.dialogs
      expect(kept!.name).toBe('reply')
      expect(kept!.tree.children.map((child) => (typeof child === 'string' ? child : child.type))).toEqual(['Field', 'Link', 'Input'])
      const scoped = Object.fromEntries(carried.resources.map((model) => [model.name, model]))
      expect(kept!.reads).toEqual(compileReadPlan(kept!.tree, { models: scoped, root: 'tickets' }).plan)
      expect(JSON.stringify(kept!.reads)).not.toContain('customers')
    })

    it('keep a link out of the source, which the app draws as one that says so', () => {
      expect(carried.dialogs[0]!.tree.children[1]).toMatchObject({ type: 'Link', props: { to: { kind: 'record', resource: 'customers' } } })
    })

    it('leave out a flow whose call reads an input that went with them, and its dialog, and keep the flows that stay within the source', () => {
      expect(carried.views[0]!.actions.map((action) => action.name)).toEqual(['notes', 'web', 'close', 'reply'])
      expect(carried.dialogs.map((dialog) => dialog.name)).toEqual(['reply'])
    })
  })
})
