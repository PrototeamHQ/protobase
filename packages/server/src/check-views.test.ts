import { describe, expect, it } from 'vitest'
import { f, l, resource, view, type AppAddress } from '@protobase/schema'
import { maxThreadLimit } from '@protobase/layout'
import { checkViews } from './check-views'
import { maxPageSize } from './params'
import type { Registry } from './registry'

const payments = resource('payments')
  .table('payments')
  .fields({ id: f.integer(), method: f.enum(['bank_transfer', 'ideal']).filterable(), reference: f.text(), iban: f.text().sensitive() })
  .primaryKey((r) => r.id)

const registry = { entries: [{ name: 'payments', model: payments.toModel() }] } as unknown as Registry

describe('checkViews', () => {
  it('takes a record condition on a section and refuses a syntax error or an unknown field', () => {
    const conditioned = (when: string) => view<typeof payments>('payments').layout((r) => [l.section('Bank', [r.reference], { when })]).toModel()
    expect(() => checkViews(registry, [conditioned('method = "ideal"')])).not.toThrow()
    expect(() => checkViews(registry, [conditioned('method =')])).toThrow('View "payments": section "Bank": "when" is not a valid condition')
    expect(() => checkViews(registry, [conditioned('nope = 1')])).toThrow('View "payments": section "Bank": unknown field "nope" on payments')
  })

  it("checks a tab's record condition, and refuses two tabs that open at one address", () => {
    const tabs = (when: string, value = 'bank') => view<typeof payments>('payments').layout((r) => [l.tab('Payment', [l.section('Payment', [r.method])]), l.tab('Bank', [l.section('Bank', [r.reference])], { when, param: 'view', value }), l.tab('Again', [l.section('Again', [r.reference])], { param: 'view', value: 'again' })]).toModel()
    expect(() => checkViews(registry, [tabs("method = 'bank_transfer'")])).not.toThrow()
    expect(() => checkViews(registry, [tabs('nope = 1')])).toThrow('View "payments": tab "Bank": unknown field "nope" on payments')
    expect(() => checkViews(registry, [tabs("method = 'ideal'", 'again')])).toThrow('View "payments": tab "Again" opens at ?view=again, as another tab does')
  })

  it('takes labels for values of an enum', () => {
    const labelled = view<typeof payments>('payments').fields((r) => ({ method: r.method.valueLabels({ ideal: 'iDEAL' }) }))
    expect(() => checkViews(registry, [labelled.toModel()])).not.toThrow()
  })

  it('refuses labels for values the enum does not have, or on a field that is not an enum', () => {
    const stale = view<typeof payments>('payments').toModel()
    stale.fields = { method: { valueLabels: { cash: 'Cash' } }, reference: { valueLabels: { x: 'X' } } }
    expect(() => checkViews(registry, [stale])).toThrow('value label "cash" is not a value of "method"')
    expect(() => checkViews(registry, [stale])).toThrow('value labels of "reference" need an enum field')
  })

  it('takes descriptions for values of an enum, and refuses descriptions for values it does not have or on another field', () => {
    const described = view<typeof payments>('payments').fields((r) => ({ method: r.method.valueDescriptions({ ideal: 'Paid at once from a Dutch bank' }) }))
    expect(() => checkViews(registry, [described.toModel()])).not.toThrow()
    const stale = view<typeof payments>('payments').toModel()
    stale.fields = { method: { valueDescriptions: { cash: 'In the shop' } }, reference: { valueDescriptions: { x: 'X' } } }
    expect(() => checkViews(registry, [stale])).toThrow('value description "cash" is not a value of "method"')
    expect(() => checkViews(registry, [stale])).toThrow('value descriptions of "reference" need an enum field')
  })

  it('takes colours for values of an enum, and refuses colours for values it does not have or on another field', () => {
    const coloured = view<typeof payments>('payments').fields((r) => ({ method: r.method.valueColors({ ideal: '#cc0066', bank_transfer: 'blue' }).badgeShape('arrow') }))
    expect(() => checkViews(registry, [coloured.toModel()])).not.toThrow()
    const stale = view<typeof payments>('payments').toModel()
    stale.fields = { method: { valueColors: { cash: '#00a651' } }, reference: { valueColors: { x: '#000' } } }
    expect(() => checkViews(registry, [stale])).toThrow('value colour "cash" is not a value of "method"')
    expect(() => checkViews(registry, [stale])).toThrow('value colours of "reference" need an enum field')
  })

  it('takes waiting values of an enum, and refuses values it does not have or another field', () => {
    const waiting = view<typeof payments>('payments').fields((r) => ({ method: r.method.waitingValues(['bank_transfer']) }))
    expect(() => checkViews(registry, [waiting.toModel()])).not.toThrow()
    const stale = view<typeof payments>('payments').toModel()
    stale.fields = { method: { waitingValues: ['cash'] }, reference: { waitingValues: ['x'] } }
    expect(() => checkViews(registry, [stale])).toThrow('waiting value "cash" is not a value of "method"')
    expect(() => checkViews(registry, [stale])).toThrow('waiting values of "reference" need an enum field')
  })

  it('takes a currency on a decimal field and a sign on an integer field only', () => {
    const priced = resource('prices').table('prices').fields({ id: f.integer(), amount: f.decimal({ precision: 10, scale: 2 }), change: f.integer(), note: f.text() }).primaryKey((r) => r.id)
    const prices = { entries: [{ name: 'prices', model: priced.toModel() }] } as unknown as Registry
    const hinted = view<typeof priced>('prices').fields((r) => ({ amount: r.amount.currency('EUR'), change: r.change.format('signed') }))
    expect(() => checkViews(prices, [hinted.toModel()])).not.toThrow()
    const wrong = view<typeof priced>('prices').fields((r) => ({ change: r.change.currency('EUR'), note: r.note.format('signed') }))
    expect(() => checkViews(prices, [wrong.toModel()])).toThrow('currency of "change" needs a decimal field, not integer')
    expect(() => checkViews(prices, [wrong.toModel()])).toThrow(`format('signed') of "note" needs an integer field, not text`)
  })

  it('takes the text format on an enum only', () => {
    const states = resource('states').table('states').fields({ id: f.integer(), status: f.enum(['active', 'on_hold']), note: f.text() }).primaryKey((r) => r.id)
    const registry = { entries: [{ name: 'states', model: states.toModel() }] } as unknown as Registry
    expect(() => checkViews(registry, [view<typeof states>('states').fields((r) => ({ status: r.status.format('text') })).toModel()])).not.toThrow()
    expect(() => checkViews(registry, [view<typeof states>('states').fields((r) => ({ note: r.note.format('text') })).toModel()])).toThrow(`format('text') of "note" shows an enum in words, and "note" is text`)
  })

  it('takes the duration format on a number field of milliseconds only', () => {
    const moves = resource('moves').table('moves').fields({ id: f.integer(), paused_ms: f.integer(), took: f.decimal({ precision: 10, scale: 1 }), note: f.text() }).primaryKey((r) => r.id)
    const registry = { entries: [{ name: 'moves', model: moves.toModel() }] } as unknown as Registry
    expect(() => checkViews(registry, [view<typeof moves>('moves').fields((r) => ({ paused_ms: r.paused_ms.prefix('for ').format('duration'), took: r.took.format('duration') })).toModel()])).not.toThrow()
    expect(() => checkViews(registry, [view<typeof moves>('moves').fields((r) => ({ note: r.note.format('duration') })).toModel()])).toThrow(`format('duration') of "note" needs a number field of milliseconds, not text`)
  })

  it('takes the seconds format on a number field and decimal bytes on an integer field only', () => {
    const moves = resource('moves').table('moves').fields({ id: f.integer(), paused_ms: f.integer(), lag_bytes: f.bigint(), took: f.decimal({ precision: 10, scale: 1 }), note: f.text() }).primaryKey((r) => r.id)
    const registry = { entries: [{ name: 'moves', model: moves.toModel() }] } as unknown as Registry
    expect(() => checkViews(registry, [view<typeof moves>('moves').fields((r) => ({ paused_ms: r.paused_ms.format('seconds'), lag_bytes: r.lag_bytes.format('decimal-bytes') })).toModel()])).not.toThrow()
    expect(() => checkViews(registry, [view<typeof moves>('moves').fields((r) => ({ note: r.note.format('seconds') })).toModel()])).toThrow(`format('seconds') of "note" needs a number field of milliseconds, not text`)
    expect(() => checkViews(registry, [view<typeof moves>('moves').fields((r) => ({ took: r.took.format('decimal-bytes') })).toModel()])).toThrow(`format('decimal-bytes') of "took" needs an integer field, not decimal`)
  })

  it('leaves an optional field off the create form, and refuses that for a field a create needs', () => {
    const notes = resource('notes').table('notes').fields({ id: f.integer(), title: f.text(), pinned: f.boolean(), starred: f.boolean().default(false), topic: f.text().optional() }).primaryKey((r) => r.id)
    const noteRegistry = { entries: [{ name: 'notes', model: notes.toModel() }] } as unknown as Registry
    const leaving = view<typeof notes>('notes').fields((r) => ({ topic: r.topic.notOnCreate(), starred: r.starred.notOnCreate() }))
    expect(() => checkViews(noteRegistry, [leaving.toModel()])).not.toThrow()
    const needed = view<typeof notes>('notes').fields((r) => ({ title: r.title.notOnCreate() }))
    expect(() => checkViews(noteRegistry, [needed.toModel()])).toThrow('View "notes": notOnCreate "title" is a field a create needs: make it optional or give it a default')
    const flag = view<typeof notes>('notes').fields((r) => ({ pinned: r.pinned.notOnCreate() }))
    expect(() => checkViews(noteRegistry, [flag.toModel()])).toThrow('View "notes": notOnCreate "pinned" is a field a create needs: make it optional or give it a default')
  })

  it('takes multiline on a text field only', () => {
    const multiline = view<typeof payments>('payments').fields((r) => ({ reference: r.reference.multiline() }))
    expect(() => checkViews(registry, [multiline.toModel()])).not.toThrow()
    const written = view<typeof payments>('payments').toModel()
    written.fields = { method: { multiline: true } }
    expect(() => checkViews(registry, [written])).toThrow('View "payments": multiline "method" needs a text field, not enum')
  })

  it('takes an email, phone or url format on a text field only', () => {
    const linked = view<typeof payments>('payments').fields((r) => ({ reference: r.reference.format('url') }))
    expect(() => checkViews(registry, [linked.toModel()])).not.toThrow()
    const written = view<typeof payments>('payments').toModel()
    written.fields = { method: { format: 'phone' } }
    expect(() => checkViews(registry, [written])).toThrow(`View "payments": format('phone') of "method" needs a text field, not enum`)
  })

  it("takes a link text on a url format only, naming the resource's fields", () => {
    const linked = view<typeof payments>('payments').fields((r) => ({ reference: r.reference.format('url', { text: 'Paid by {{method}}' }) }))
    expect(() => checkViews(registry, [linked.toModel()])).not.toThrow()
    const unknown = view<typeof payments>('payments').fields((r) => ({ reference: r.reference.format('url', { text: '{{payer}}' }) }))
    expect(() => checkViews(registry, [unknown.toModel()])).toThrow(`View "payments": link text of "reference" names field "payer", which payments does not have`)
    const written = view<typeof payments>('payments').toModel()
    written.fields = { reference: { format: 'email', linkText: 'Mail' } }
    expect(() => checkViews(registry, [written])).toThrow(`View "payments": link text of "reference" needs format('url')`)
  })

  it('takes markdown on a text field only', () => {
    const markdown = view<typeof payments>('payments').fields((r) => ({ reference: r.reference.markdown() }))
    expect(() => checkViews(registry, [markdown.toModel()])).not.toThrow()
    const written = view<typeof payments>('payments').toModel()
    written.fields = { method: { markdown: true } }
    expect(() => checkViews(registry, [written])).toThrow('View "payments": markdown "method" needs a text field, not enum')
  })

  it('takes HTML on a text field only, and not with markdown', () => {
    const html = view<typeof payments>('payments').fields((r) => ({ reference: r.reference.html() }))
    expect(() => checkViews(registry, [html.toModel()])).not.toThrow()
    const written = view<typeof payments>('payments').toModel()
    written.fields = { method: { html: true } }
    expect(() => checkViews(registry, [written])).toThrow('View "payments": html "method" needs a text field, not enum')
    written.fields = { reference: { markdown: true, html: true } }
    expect(() => checkViews(registry, [written])).toThrow('View "payments": "reference" is markdown or HTML, not both')
  })

  it('refuses a field type that is none of the built-in ones', () => {
    const shown = view<typeof payments>('payments').fields((r) => ({ reference: r.reference.widget('iban', { mask: true }) })).toModel()
    expect(() => checkViews(registry, [shown])).toThrow('View "payments": field "reference" names field type "iban", which is none of the built-in ones')
  })

  it('refuses a derived title that reads a sensitive field', () => {
    expect(() => checkViews(registry, [view<typeof payments>('payments').titleFrom((r) => r.reference).toModel()])).not.toThrow()
    expect(() => checkViews(registry, [view<typeof payments>('payments').titleFrom((r) => r.iban).toModel()])).toThrow('sensitive field "iban" cannot be in the title')
  })

  it('refuses a reader field as the title, which a relation label cannot ask for', () => {
    const readable = { entries: [{ name: 'payments', model: { ...payments.toModel(), fields: { ...payments.toModel().fields, label: { type: 'text', reader: { reads: ['reference'] } } } } }] } as unknown as Registry
    const titled = { ...view<typeof payments>('payments').toModel(), title: 'label' }
    expect(() => checkViews(readable, [titled])).toThrow('View "payments": the title "label" is a reader field, which no list pointing at the record can ask for; derive the title from it with .titleFrom((r) => r.label)')
  })

  it('refuses the built-in members field type on a field that is no JSON', () => {
    const shown = view<typeof payments>('payments').fields((r) => ({ reference: r.reference.widget('members') })).toModel()
    expect(() => checkViews(registry, [shown])).toThrow('View "payments": field "reference" is text, and its field type "members" shows only json')
  })

  it('wants links to go to addresses the app has, or out of it', () => {
    const linked = (to: AppAddress) => view<typeof payments>('payments').actions((a) => [a.link('go', { label: 'Go', to })]).toModel()
    expect(() => checkViews(registry, [linked({ kind: 'list', resource: 'payments', filter: 'method = "{{method}}"' })])).not.toThrow()
    expect(() => checkViews(registry, [linked({ kind: 'page', page: 'overview' })], ['overview'])).not.toThrow()
    expect(() => checkViews(registry, [linked({ kind: 'list', resource: 'refunds' })])).toThrow('View "payments": action "go": unknown resource "refunds"')
    expect(() => checkViews(registry, [linked({ kind: 'page', page: 'overview' })])).toThrow('action "go": unknown page "overview"')
    expect(() => checkViews(registry, [linked({ kind: 'form', about: { resource: 'payments', key: '{{id}}' } })])).not.toThrow()
    expect(() => checkViews(registry, [linked({ kind: 'form', about: { resource: 'payments', key: '{{reference}}' } })])).toThrow('action "go": about: "{{reference}}" is not the key of a record of payments')
    expect(() => checkViews(registry, [linked({ kind: 'record', resource: 'payments', key: '{{iban}}' })])).toThrow('sensitive field "iban" cannot be in an action')
    const written = view<typeof payments>('payments').toModel()
    written.actions = [{ name: 'old', label: 'Old', bulk: false, run: { kind: 'link', href: '/payments/{{id}}' } }]
    expect(() => checkViews(registry, [written])).toThrow('action "old": href "/payments/{{id}}" points inside the app; give the link `to` instead')
  })

  it("wants a record's page to open an address the app has", () => {
    const opens = (to: AppAddress | AppAddress[]) => view<typeof payments>('payments').recordOpens(to).toModel()
    expect(() => checkViews(registry, [opens({ kind: 'record', resource: 'payments', key: '{{reference}}', run: '{{id}}' })])).not.toThrow()
    expect(() => checkViews(registry, [opens({ kind: 'record', resource: 'refunds', key: '{{id}}' })])).toThrow('View "payments": recordOpens: unknown resource "refunds"')
    expect(() => checkViews(registry, [opens([{ kind: 'record', resource: 'payments', key: '{{id}}' }, { kind: 'page', page: 'refunds' }])])).toThrow('View "payments": recordOpens choice 2: unknown page "refunds"')
  })

  it('checks that a record supplies the field selecting the item to open', () => {
    const opens = (item: string) => view<typeof payments>('payments').recordOpens({ kind: 'record', resource: 'payments', key: '{{reference}}', item }).toModel()
    expect(() => checkViews(registry, [opens('{{id}}')])).not.toThrow()
    expect(() => checkViews(registry, [opens('{{missing_item}}')])).toThrow('recordOpens: "{{missing_item}}" is not a field of payments')
  })

  it("checks the condition under which a record's page opens elsewhere, on the record's own fields", () => {
    const opens = (when: string) => view<typeof payments>('payments').recordOpens({ kind: 'record', resource: 'payments', key: '{{reference}}' }, { when }).toModel()
    expect(() => checkViews(registry, [opens("method = 'ideal'")])).not.toThrow()
    expect(() => checkViews(registry, [opens('nope = 1')])).toThrow('View "payments": recordOpens when: unknown field "nope" on payments')
    expect(() => checkViews(registry, [opens('reference = @user.id')])).toThrow('View "payments": recordOpens when: "@user.id" is no field of payments itself; it reads only the record\'s own fields')
  })

  it('wants action inputs to fit: an update or a create to take them, and a choice of records to pick from a resource the app has', () => {
    const asked = view<typeof payments>('payments').actions((a) => [a.create('refund', { resource: 'payments', values: {}, label: 'Refund', inputs: (i) => [i.choice('to', { label: 'To', resource: 'payments' })] })]).toModel()
    expect(() => checkViews(registry, [asked])).not.toThrow()
    const written = structuredClone(asked)
    written.actions = [{ name: 'refund', label: 'Refund', bulk: false, run: { kind: 'create', resource: 'payments', values: {} }, inputs: [{ name: 'to', kind: 'choice', label: 'To', required: true, resource: 'accounts' }] }]
    expect(() => checkViews(registry, [written])).toThrow('View "payments": action "refund": input "to" picks from resource "accounts", which the app does not have')
    written.actions = [{ name: 'paid', label: 'Paid', bulk: false, run: { kind: 'delete' }, inputs: [{ name: 'x', kind: 'text', label: 'X', required: true }, { name: 'x', kind: 'text', label: 'X', required: true }] }]
    expect(() => checkViews(registry, [written])).toThrow('action "paid": inputs are for an update or a create, and a delete action takes none')
    expect(() => checkViews(registry, [written])).toThrow('action "paid": input "x" is declared twice')
  })

  it('wants a checklist that takes its boxes from the record to read a JSON field it has', () => {
    const waits = resource('waits').table('waits').fields({ id: f.integer(), checklist: f.json(), checked: f.json(), note: f.text() }).primaryKey((r) => r.id)
    const waitRegistry = { entries: [{ name: 'waits', model: waits.toModel() }] } as unknown as Registry
    const signOff = (from: string) =>
      view<typeof waits>('waits')
        .actions((a) => [a.update('sign_off', { label: 'Sign off', bulk: true, inputs: (i) => [i.checklist('checked', { label: 'Checked', from })], set: { checked: '{{checked}}' } })])
        .toModel()
    expect(() => checkViews(waitRegistry, [signOff('checklist')])).not.toThrow()
    expect(() => checkViews(waitRegistry, [signOff('nope')])).toThrow('action "sign_off": input "checked" takes its boxes from field "nope", which waits does not have')
    expect(() => checkViews(waitRegistry, [signOff('note')])).toThrow('input "checked" takes its boxes from field "note", which is no JSON field')
  })

  it('lets an update ask for inputs, and wants each {{input}} it sets to be one of them', () => {
    const asked = view<typeof payments>('payments').actions((a) => [a.update('note', { label: 'Note', inputs: (i) => [i.text('note', { label: 'Note' })], set: { id: '{{note}}' } })]).toModel()
    expect(() => checkViews(registry, [asked])).not.toThrow()
    const written = structuredClone(asked)
    written.actions = [{ name: 'note', label: 'Note', bulk: false, run: { kind: 'update', values: { id: '{{nope}}' } } }]
    expect(() => checkViews(registry, [written])).toThrow('action "note": set "id" names input "nope", which it does not ask for')
  })

  it('wants an update to write {{@now}} only into a timestamp field', () => {
    const hosts = resource('hosts').table('hosts').fields({ id: f.integer().readOnly(), name: f.text(), maintenance_since: f.timestamp().optional() }).primaryKey((r) => r.id)
    const hostRegistry = { entries: [{ name: 'hosts', model: hosts.toModel() }] } as unknown as Registry
    const stamping = (field: 'maintenance_since' | 'name') => view<typeof hosts>('hosts').actions((a) => [a.update('maintenance', { label: 'Maintenance', set: { [field]: '{{@now}}' } })]).toModel()
    expect(() => checkViews(hostRegistry, [stamping('maintenance_since')])).not.toThrow()
    expect(() => checkViews(hostRegistry, [stamping('name')])).toThrow('View "hosts": action "maintenance": set "name" is {{@now}}, which only a timestamp field takes')
  })

  it('wants an AI action to write a text or enum field the API writes, from a prompt that reads fields the resource has', () => {
    const tickets = resource('tickets').table('tickets').fields({ id: f.integer().readOnly(), title: f.text(), priority: f.enum(['low', 'high']), secret: f.text().sensitive() }).primaryKey((r) => r.id)
    const ticketRegistry = { entries: [{ name: 'tickets', model: tickets.toModel() }] } as unknown as Registry
    const ai = (prompt: string, writes: string) => {
      const written = view<typeof tickets>('tickets').toModel()
      written.actions = [{ name: 'triage', label: 'Triage', bulk: false, run: { kind: 'ai', prompt, writes } }]
      return () => checkViews(ticketRegistry, [written])
    }
    expect(ai('How urgent is {{title}}?', 'priority')).not.toThrow()
    expect(ai('Translate {{title}}', 'title')).not.toThrow()
    expect(ai('How urgent?', 'priority')).toThrow('View "tickets": action "triage": its prompt must name at least one {{field}} of the record')
    expect(ai('{{body}}', 'priority')).toThrow('action "triage": its prompt names field "body", which tickets does not have')
    expect(ai('{{title}}', 'summary')).toThrow('action "triage": it writes field "summary", which tickets does not have')
    expect(ai('{{title}}', 'id')).toThrow('action "triage": it writes "id", which is integer, not text or an enum')
    expect(ai('{{title}}', 'id')).toThrow('action "triage": it writes "id", which is readOnly()')
    expect(ai('{{secret}}', 'title')).toThrow('sensitive field "secret" cannot be in an action')
    expect(ai('{{title}}', 'secret')).toThrow('sensitive field "secret" cannot be in an action')
  })

  it('wants a create action to set fields another resource may be created with, from fields of the record and its inputs', () => {
    const refunds = resource('refunds').table('refunds').fields({ id: f.integer().readOnly(), payment_id: f.relation('payments'), reason: f.text(), note: f.text() }).primaryKey((r) => r.id)
    const both = { entries: [...registry.entries, { name: 'refunds', model: refunds.toModel() }] } as unknown as Registry
    const create = (target: string, values: Record<string, unknown>) => {
      const written = view<typeof payments>('payments').toModel()
      written.actions = [{ name: 'refund', label: 'Refund', bulk: false, inputs: [{ name: 'note', kind: 'text', label: 'Note', required: false }], run: { kind: 'create', resource: target, values } }]
      return () => checkViews(both, [written])
    }
    expect(create('refunds', { payment_id: '{{id}}', reason: 'Paid by {{method}}', note: '{{@form.note}}' })).not.toThrow()
    expect(create('credits', { payment_id: '{{id}}' })).toThrow('View "payments": action "refund": it creates a record of resource "credits", which the app does not have')
    expect(create('refunds', { amount: 1 })).toThrow('action "refund": it sets field "amount", which refunds does not have')
    expect(create('refunds', { id: 1 })).toThrow('action "refund": it sets "id", which is readOnly()')
    expect(create('refunds', { payment_id: '{{nope}}' })).toThrow('action "refund": its values name field "nope", which payments does not have')
    expect(create('refunds', { note: '{{@form.why}}' })).toThrow('action "refund": "{{@form.why}}" names input "why", which it does not ask for')
    expect(create('refunds', { note: '{{iban}}' })).toThrow('sensitive field "iban" cannot be in an action')
  })

  it('wants a create page to be a page of the app', () => {
    const created = view<typeof payments>('payments').create({ page: 'new-payment' }).toModel()
    expect(() => checkViews(registry, [created], ['new-payment'])).not.toThrow()
    expect(() => checkViews(registry, [created])).toThrow('View "payments": create: unknown page "new-payment"')
  })

  it('lets a create link give values beyond the fields to a resource whose view opens a create page', () => {
    const linked = view<typeof payments>('payments').actions((a) => [a.link('again', { label: 'Again', to: { kind: 'create', resource: 'payments', values: { invoice_id: '{{id}}' } } })])
    expect(() => checkViews(registry, [linked.toModel()])).toThrow('action "again": values: unknown field "invoice_id" on payments')
    expect(() => checkViews(registry, [linked.create({ page: 'new-payment' }).toModel()], ['new-payment'])).not.toThrow()
  })

  it("wants a link to a record's URL to name a field the resource has, and {{host}} only in the label of an href", () => {
    const written = view<typeof payments>('payments').toModel()
    written.actions = [{ name: 'bank', label: 'View on {{host}}', bulk: false, run: { kind: 'link', href: '{{reference}}' } }]
    expect(() => checkViews(registry, [written])).not.toThrow()
    written.actions = [{ name: 'bank', label: 'View on {{host}}', bulk: false, run: { kind: 'link', href: '{{website}}' } }]
    expect(() => checkViews(registry, [written])).toThrow('View "payments": action "bank": href names field "website", which payments does not have')
    written.actions = [{ name: 'iban', label: 'Bank', bulk: false, run: { kind: 'link', href: '{{iban}}' } }]
    expect(() => checkViews(registry, [written])).toThrow('sensitive field "iban" cannot be in an action')
    written.actions = [{ name: 'list', label: 'All on {{host}}', bulk: false, run: { kind: 'link', to: { kind: 'list', resource: 'payments' } } }]
    expect(() => checkViews(registry, [written])).toThrow('View "payments": action "list": the label names {{host}}, which only a link with an href has')
  })

  it("checks a named list's displays like the view's, naming the list", () => {
    const named = view<typeof payments>('payments').namedList('updates', (v) => v.names({ singular: 'Update', plural: 'Updates' }).list((r, d) => ({ columns: [r.reference], displays: [d.board({ by: r.method, title: r.reference })] })))
    expect(() => checkViews(registry, [named.toModel()])).not.toThrow()
    const written = named.toModel()
    written.lists![0]!.list = { columns: ['reference'], displays: [{ kind: 'board', name: 'board', by: 'reference' }] }
    expect(() => checkViews(registry, [written])).toThrow('View "payments" list "updates": display "board": "reference" on payments is text, not an enum')
  })

  it('wants a board in columns of a filterable enum', () => {
    const board = view<typeof payments>('payments').list((r, d) => ({ columns: [r.reference], displays: [d.board({ by: r.method, title: r.reference })] }))
    expect(() => checkViews(registry, [board.toModel()])).not.toThrow()
    const written = view<typeof payments>('payments').toModel()
    written.list = { columns: ['reference'], displays: [{ kind: 'board', name: 'board', by: 'reference' }] }
    expect(() => checkViews(registry, [written])).toThrow('View "payments": display "board": "reference" on payments is text, not an enum, whose values are the board\'s columns')
  })

  it('wants a calendar by a filterable date or timestamp', () => {
    const written = view<typeof payments>('payments').toModel()
    written.list = { columns: ['reference'], displays: [{ kind: 'calendar', name: 'calendar', start: 'reference' }] }
    expect(() => checkViews(registry, [written])).toThrow('View "payments": display "calendar": start "reference" on payments is text, not a date or timestamp')
  })

  it('wants a timeline by a filterable date or timestamp', () => {
    const written = view<typeof payments>('payments').toModel()
    written.list = { columns: ['reference'], displays: [{ kind: 'timeline', name: 'timeline', start: 'reference' }] }
    expect(() => checkViews(registry, [written])).toThrow('View "payments": display "timeline": start "reference" on payments is text, not a date or timestamp')
  })

  it('wants list displays to show fields the resource has, none of them sensitive', () => {
    const shown = view<typeof payments>('payments').list((r, d) => ({ columns: [r.reference], displays: [d.cards({ badge: r.method, meta: [r.iban] })] }))
    expect(() => checkViews(registry, [shown.toModel()])).toThrow('View "payments": sensitive field "iban" cannot be in a list display')
    const stale = view<typeof payments>('payments').toModel()
    stale.list = { columns: ['reference'], displays: [{ kind: 'cards', name: 'cards', meta: ['paidOn'] }] }
    expect(() => checkViews(registry, [stale])).toThrow('View "payments": display "cards" names field "paidOn", which payments does not have')
  })

  it('refuses a sensitive field among the fields of a flags filter', () => {
    const written = view<typeof payments>('payments').toModel()
    written.filters = [{ kind: 'flags', fields: ['reference', 'iban'], label: 'Known' }]
    expect(() => checkViews(registry, [written])).toThrow('View "payments": sensitive field "iban" cannot be in a filter')
  })

  it("wants a cards display's photos to fit the resources", () => {
    const shown = (resource: string) => view<typeof payments>('payments').list((r, d) => ({ columns: [r.reference], displays: [d.cards({ title: r.reference }, { photos: { resource, field: 'payment_id', image: 'scan' } })] }))
    expect(() => checkViews(registry, [shown('receipts').toModel()])).toThrow('View "payments": display "cards" photos: unknown resource "receipts"')
  })

  it("wants a list's cards displays to name the same photos, which its records load with", () => {
    const scans = resource('scans').table('scans').fields({ id: f.integer(), payment_id: f.relation('payments').filterable(), scan: f.file(), page: f.integer().sortable() }).primaryKey((r) => r.id)
    const withScans = { entries: [...registry.entries, { name: 'scans', model: scans.toModel() }] } as unknown as Registry
    const shown = (sort: string) =>
      view<typeof payments>('payments').list((r, d) => ({
        columns: [r.reference],
        displays: [
          d.cards({ title: r.reference }, { photos: { resource: 'scans', field: 'payment_id', image: 'scan', sort: 'page' } }),
          d.cards({ title: r.reference }, { name: 'plain' }),
          d.cards({ title: r.reference }, { name: 'gallery', photos: { resource: 'scans', field: 'payment_id', image: 'scan', sort } }),
        ],
      }))
    expect(() => checkViews(withScans, [shown('page').toModel()])).not.toThrow()
    expect(() => checkViews(withScans, [shown('page desc').toModel()])).toThrow('View "payments": display "gallery" photos: the list\'s records load with one set of photos, so name those of display "cards"')
  })

  it('checks the related tables inside a group', () => {
    const written = view<typeof payments>('payments').toModel()
    written.layout = [{ kind: 'group', title: 'More', items: [{ kind: 'related', title: 'Scans', resource: 'receipts', field: 'payment_id' }] }]
    expect(() => checkViews(registry, [written])).toThrow('View "payments": related "Scans"')
  })

  it('takes one related section of lines', () => {
    const installments = resource('installments')
      .table('installments')
      .fields({ id: f.integer(), organization_id: f.text(), payment_id: f.relation('payments').filterable(), position: f.integer().sortable(), note: f.text() })
      .primaryKey((r) => r.id)
      .tenant((r) => r.organization_id)
      .position((r) => r.position, { within: (r) => r.payment_id })
    const withInstallments = { entries: [...registry.entries, { name: 'installments', model: installments.toModel() }] } as unknown as Registry
    const lines = (count: number) =>
      view<typeof payments>('payments').layout(() => Array.from({ length: count }, (_, index) => l.related(`Installments ${index}`, { resource: 'installments', field: 'payment_id', lines: true }))).toModel()
    expect(() => checkViews(withInstallments, [lines(1)])).not.toThrow()
    expect(() => checkViews(withInstallments, [lines(2)])).toThrow('View "payments": only one related section holds the lines')
    const detailed = (details: string[]) => view<typeof payments>('payments').layout(() => [l.related('Installments', { resource: 'installments', field: 'payment_id', lines: { details } })]).toModel()
    expect(() => checkViews(withInstallments, [detailed(['note'])])).not.toThrow()
    expect(() => checkViews(withInstallments, [detailed(['colour'])])).toThrow('lines: details: "colour" is no field of installments')
    expect(() => checkViews(withInstallments, [detailed(['note', 'note'])])).toThrow('lines: details: "note" is named twice')
    for (const name of ['id', 'organization_id', 'payment_id', 'position']) expect(() => checkViews(withInstallments, [detailed([name])])).toThrow(`lines: details: "${name}" is write-only or filled in by the lines themselves`)
  })

  it("checks a related section's row button against the rows and the app's pages", () => {
    const refunds = resource('refunds').table('refunds').fields({ id: f.integer(), payment_id: f.relation('payments').filterable(), verb: f.text() }).primaryKey((r) => r.id)
    const withRefunds = { entries: [...registry.entries, { name: 'refunds', model: refunds.toModel() }] } as unknown as Registry
    const buttoned = (button: { label: string; to: AppAddress }) => view<typeof payments>('payments').layout(() => [l.related('Refunds', { resource: 'refunds', field: 'payment_id', button })]).toModel()
    expect(() => checkViews(withRefunds, [buttoned({ label: '{{verb}}', to: { kind: 'record', resource: 'payments', key: '{{payment_id}}', tab: 'Refunds' } })])).not.toThrow()
    expect(() => checkViews(withRefunds, [buttoned({ label: '{{action}}', to: { kind: 'record', resource: 'refunds', key: '{{id}}' } })])).toThrow('View "payments": related "Refunds": button: label: "{{action}}" is not a field of refunds')
    expect(() => checkViews(withRefunds, [buttoned({ label: 'Today', to: { kind: 'page', page: 'today' } })])).toThrow('View "payments": related "Refunds": button: to: unknown page "today"')
    expect(() => checkViews(withRefunds, [buttoned({ label: 'Today', to: { kind: 'page', page: 'today' } })], ['today'])).not.toThrow()
  })

  it('checks the items inside a tab', () => {
    const written = view<typeof payments>('payments').toModel()
    written.layout = [{ kind: 'tab', title: 'Log', items: [{ kind: 'history', title: 'Changes' }] }]
    expect(() => checkViews(registry, [written])).toThrow('history "Changes" needs .history()')
  })

  it("wants a gallery's image to be a file field and its photos to fit the resources", () => {
    const scans = resource('scans').table('scans').fields({ id: f.integer(), payment_id: f.relation('payments').filterable(), scan: f.file(), page: f.integer().sortable() }).primaryKey((r) => r.id)
    const withScans = { entries: [...registry.entries, { name: 'scans', model: scans.toModel() }] } as unknown as Registry
    const gallery = (image: string | undefined, photos: { resource: string; sort?: string }) => {
      const written = view<typeof payments>('payments').toModel()
      written.layout = [{ kind: 'gallery', title: 'Scans', ...(image && { image }), photos: { field: 'payment_id', image: 'scan', ...photos } }]
      return written
    }
    expect(() => checkViews(withScans, [gallery(undefined, { resource: 'scans', sort: 'page' })])).not.toThrow()
    expect(() => checkViews(withScans, [gallery(undefined, { resource: 'receipts' })])).toThrow('View "payments": gallery "Scans": photos: unknown resource "receipts"')
    expect(() => checkViews(withScans, [gallery('reference', { resource: 'scans' })])).toThrow('View "payments": gallery "Scans": "reference" is not a file field')
    expect(() => checkViews(withScans, [gallery('cover', { resource: 'scans' })])).toThrow('View "payments": gallery "Scans" names field "cover", which payments does not have')
  })

  it("wants a cards display's favorite button to save to records each user owns", () => {
    const saved = (owned: boolean) => {
      const base = resource('saved').table('saved').fields({ id: f.integer(), user_id: f.text().readOnly(), payment_id: f.relation('payments').filterable() }).primaryKey((r) => r.id)
      return owned ? base.owner((r) => r.user_id) : base
    }
    const shown = view<typeof payments>('payments').list((r, d) => ({ columns: [r.reference], displays: [d.cards({ title: r.reference }, { favorite: { resource: 'saved', field: 'payment_id' } })] }))
    const withSaved = (owned: boolean) => ({ entries: [...registry.entries, { name: 'saved', model: saved(owned).toModel() }] }) as unknown as Registry
    expect(() => checkViews(withSaved(true), [shown.toModel()])).not.toThrow()
    expect(() => checkViews(withSaved(false), [shown.toModel()])).toThrow(`View "payments": display "cards" favorite: saved has no owner, so its records are not each user's own`)
    expect(() => checkViews(registry, [shown.toModel()])).toThrow('View "payments": display "cards" favorite: unknown resource "saved"')
  })

  it('wants a "Save search" button whose searches a view lists, and those searches to be each user\'s own', () => {
    const searches = resource('searches').table('searches').fields({ id: f.integer(), user_id: f.text().readOnly(), filter: f.text() }).primaryKey((r) => r.id).owner((r) => r.user_id)
    const all = { entries: [...registry.entries, { name: 'searches', model: searches.toModel() }] } as unknown as Registry
    const saving = view<typeof payments>('payments').saveSearch({ resource: 'searches' }).toModel()
    const listing = view<typeof searches>('searches').searchesOf((r) => ({ resource: 'payments', filter: r.filter })).toModel()
    expect(() => checkViews(all, [saving, listing])).not.toThrow()
    expect(() => checkViews(all, [saving])).toThrow('View "payments": saveSearch: no view of searches has searchesOf("payments")')
    const elsewhere = view<typeof searches>('searches').searchesOf((r) => ({ resource: 'invoices', filter: r.filter })).toModel()
    expect(() => checkViews(all, [elsewhere])).toThrow('View "searches": searchesOf: unknown resource "invoices"')
  })

  it('wants listOf to point at records with a single-column key', () => {
    const visits = resource('visits').table('visits').fields({ payment_id: f.integer(), day: f.date() }).primaryKey((r) => [r.payment_id, r.day])
    const saved = resource('saved').table('saved').fields({ id: f.integer(), payment_id: f.relation('payments'), visit_id: f.relation('visits') }).primaryKey((r) => r.id)
    const all = { entries: [...registry.entries, { name: 'visits', model: visits.toModel() }, { name: 'saved', model: saved.toModel() }] } as unknown as Registry
    expect(() => checkViews(all, [view<typeof saved>('saved').listOf((r) => r.payment_id).toModel()])).not.toThrow()
    expect(() => checkViews(all, [view<typeof saved>('saved').listOf((r) => r.visit_id).toModel()])).toThrow('View "saved": listOf: visits has a composite key, so its records cannot be listed by key')
  })

  it('wants comments, like history, only on a resource that keeps them', () => {
    const thread = view<typeof payments>('payments').layout(() => [l.comments('Notes')]).toModel()
    expect(() => checkViews(registry, [thread])).toThrow('View "payments": comments "Notes" needs .comments() on resource "payments"')
    const commented = { entries: [{ name: 'payments', model: payments.comments().toModel() }] } as unknown as Registry
    expect(() => checkViews(commented, [thread])).not.toThrow()
  })

  it('wants a map to read a position from number fields, never sensitive ones', () => {
    const shops = resource('shops').table('shops').fields({ id: f.integer(), lat: f.decimal({ precision: 8, scale: 6 }), lng: f.decimal({ precision: 9, scale: 6 }), name: f.text(), secret_lat: f.decimal({ precision: 8, scale: 6 }).sensitive() }).primaryKey((r) => r.id)
    const shopsRegistry = { entries: [{ name: 'shops', model: shops.toModel() }] } as unknown as Registry
    const mapped = (build: Parameters<ReturnType<typeof view<typeof shops>>['layout']>[0]) => view<typeof shops>('shops').layout(build).toModel()
    expect(() => checkViews(shopsRegistry, [mapped((r) => [l.map('Location', { latitude: r.lat, longitude: r.lng })])])).not.toThrow()
    expect(() => checkViews(shopsRegistry, [mapped((r) => [l.map('Location', { latitude: r.name, longitude: r.lng, zoom: 30 })])])).toThrow(
      'View "shops": map "Location": "name" on shops is text, not a number of degrees\n  - View "shops": map "Location": zoom 30 is not between 0 and 22',
    )
    expect(() => checkViews(shopsRegistry, [mapped((r) => [l.map('Location', { latitude: r.secret_lat, longitude: r.lng })])])).toThrow('View "shops": sensitive field "secret_lat" cannot be in a map')
  })

  it("takes a record's conversation over messages that point at it, and names what does not fit", () => {
    const tasks = resource('tasks').table('tasks').fields({ id: f.integer(), state: f.text() }).primaryKey((r) => r.id)
    const notes = resource('task_notes')
      .table('task_notes')
      .fields({ id: f.integer(), task_id: f.relation('tasks').filterable(), payment_id: f.relation('payments').filterable(), author: f.text(), at: f.timestamp().sortable(), body: f.text(), done: f.boolean(), secret: f.text().sensitive() })
      .primaryKey((r) => r.id)
    const conversation = { entries: [...registry.entries, { name: 'tasks', model: tasks.toModel() }, { name: 'task_notes', model: notes.toModel() }] } as unknown as Registry
    const tasksView = (...layout: ReturnType<typeof l.thread>[]) => view<typeof tasks>('tasks').layout(() => layout).toModel()
    const thread = { resource: 'task_notes', field: 'task_id', sender: 'author', time: 'at', text: 'body' }
    expect(() => checkViews(conversation, [tasksView(l.thread('Notes', thread), l.composer({ resource: 'task_notes', field: 'task_id', text: 'body' }))])).not.toThrow()
    expect(() => checkViews(conversation, [tasksView(l.thread('Notes', { ...thread, field: 'payment_id' }))])).toThrow('View "tasks": thread "Notes": field: "payment_id" on task_notes is not a relation to tasks')
    expect(() => checkViews(conversation, [tasksView(l.thread('Notes', { ...thread, time: 'body' }))])).toThrow('thread "Notes": time: "body" is text; a thread orders its messages by a date or timestamp field')
    expect(() => checkViews(conversation, [tasksView(l.thread('Notes', { ...thread, text: 'secret' }))])).toThrow('thread "Notes": "secret" on task_notes is sensitive')
    expect(() => checkViews(conversation, [tasksView(l.thread('Notes', { ...thread, text: 'done' }))])).toThrow('thread "Notes": text: "done" is boolean; a message is a text field')
    expect(() => checkViews(conversation, [tasksView(l.thread('Notes', { ...thread, sender: 'id' }))])).toThrow('thread "Notes": sender: "id" is integer; a sender is a relation or a text field')
    expect(() => checkViews(conversation, [tasksView(l.thread('Notes', { ...thread, sender: 'payment_id' }))])).not.toThrow()
    expect(() => checkViews(conversation, [tasksView(l.thread('Notes', { ...thread, status: 'author', working: "state = 'working'" }))])).not.toThrow()
    expect(() => checkViews(conversation, [tasksView(l.thread('Notes', { ...thread, status: 'done' }))])).toThrow(`thread "Notes": status: "done" is boolean; a message's status is a text or enum field`)
    expect(() => checkViews(conversation, [tasksView(l.thread('Notes', { ...thread, status: 'secret' }))])).toThrow('thread "Notes": "secret" on task_notes is sensitive')
    expect(() => checkViews(conversation, [tasksView(l.thread('Notes', { ...thread, working: 'busy = true' }))])).toThrow('thread "Notes": working: ')
    expect(() => checkViews(conversation, [tasksView(l.thread('Notes', { ...thread, limit: 501 }))])).toThrow('thread "Notes": limit must be a whole number from 1 to 500')
    // A thread loads one page at a time, so its largest limit is the API's largest page
    expect(maxThreadLimit).toBe(maxPageSize)
    expect(() => checkViews(conversation, [tasksView(l.thread('Notes', { ...thread, resource: 'nope' }))])).toThrow('thread "Notes": unknown resource "nope"')
    const calls = { resource: 'task_notes', field: 'task_id', name: 'body', time: 'at', status: 'author', input: 'body', error: 'body' }
    expect(() => checkViews(conversation, [tasksView(l.thread('Notes', { ...thread, calls }))])).not.toThrow()
    expect(() => checkViews(conversation, [tasksView(l.thread('Notes', { ...thread, calls: { ...calls, field: 'payment_id' } }))])).toThrow('thread "Notes": calls: field: "payment_id" on task_notes is not a relation to tasks')
    expect(() => checkViews(conversation, [tasksView(l.thread('Notes', { ...thread, calls: { ...calls, status: 'done' } }))])).toThrow(`thread "Notes": calls: status: "done" is boolean; a tool call's status is a text or enum field`)
    expect(() => checkViews(conversation, [tasksView(l.thread('Notes', { ...thread, calls: { ...calls, result: 'secret' } }))])).toThrow('thread "Notes": calls: "secret" on task_notes is sensitive')
    expect(() => checkViews(conversation, [tasksView(l.thread('Notes', { ...thread, calls: { ...calls, time: 'nope' } }))])).toThrow('thread "Notes": calls: time: unknown field "nope" on task_notes')
    expect(() => checkViews(conversation, [tasksView(l.composer({ resource: 'task_notes', field: 'payment_id', text: 'done' }))])).toThrow(
      'composer of task_notes: field: "payment_id" on task_notes is not a relation to tasks',
    )
    expect(() => checkViews(conversation, [tasksView(l.composer({ resource: 'task_notes', field: 'task_id', text: 'done' }))])).toThrow('composer of task_notes: text: "done" is boolean; a message is written into a text field')
    const carded = (actions: string[]) => view<typeof tasks>('tasks').record({ conversation: { ...thread, field: 'task_id', cards: { resource: 'task_notes', field: 'payment_id', actions } } }).toModel()
    expect(() => checkViews(conversation, [carded(['confirm'])])).toThrow('View "tasks": record conversation of task_notes: cards: actions: "confirm" is no named action of the task_notes view')
    const page = (field: string) => view<typeof tasks>('tasks').record({ conversation: { ...thread, field } }).toModel()
    expect(() => checkViews(conversation, [page('task_id')])).not.toThrow()
    expect(() => checkViews(conversation, [page('payment_id')])).toThrow('View "tasks": record conversation of task_notes: field: "payment_id" on task_notes is not a relation to tasks')
  })
})
