import { describe, expect, it } from 'vitest'
import { f, l, resource, restrictModel, view, type FlowStep, type ResourceModel } from '@protobase/schema'
import { prunePageDestinations, pruneView } from './view-access'

const customers = resource('customers').table('customers').fields({ id: f.integer(), name: f.text().filterable() }).primaryKey((r) => r.id)
const repairs = resource('repairs')
  .table('repairs')
  .fields({
    id: f.integer(),
    number: f.text().filterable().sortable(),
    customerId: f.relation('customers').filterable(),
    estimate: f.decimal({ precision: 8, scale: 2 }),
    costPrice: f.decimal({ precision: 8, scale: 2 }).filterable().sortable(),
    status: f.enum(['booked', 'ready']).filterable(),
    bookedOn: f.timestamp().sortable(),
    urgent: f.boolean().filterable(),
    insured: f.boolean(),
    paid: f.boolean().filterable(),
  })
  .primaryKey((r) => r.id)

const repairPhotos = resource('repair_photos')
  .table('repair_photos')
  .fields({ id: f.integer(), repairId: f.relation('repairs').filterable(), position: f.integer().sortable(), photo: f.file() })
  .primaryKey((r) => r.id)

const customerRepairs = resource('customer_repairs')
  .table('customer_repairs')
  .fields({ id: f.integer(), customerId: f.relation('customers').filterable(), repairId: f.relation('repairs') })
  .primaryKey((r) => r.id)

const all = { customers: customers.toModel(), repairs: repairs.toModel(), repair_photos: repairPhotos.toModel(), customer_repairs: customerRepairs.toModel() }

// The models as a caller who cannot read `hidden` and cannot see the `gone` resources gets them, as `/meta` does.
const without = (hidden: Record<string, string[]>, gone: string[] = []): Record<string, ResourceModel> =>
  Object.fromEntries(
    Object.entries(all)
      .filter(([name]) => !gone.includes(name))
      .map(([name, model]) => {
        const readableFields = Object.keys(model.fields).filter((field) => !hidden[name]?.includes(field))
        return [name, restrictModel(model, { readableFields, writableFields: { create: readableFields, update: readableFields } })]
      }),
  )

describe('pruneView', () => {
  it('narrows a flags filter to the fields the caller can read, and leaves it out with none', () => {
    const repairsView = view<typeof repairs>('repairs').filters((r, w) => [w.flags([r.paid, r.urgent], { label: 'Attention' })]).toModel()
    const filters = (hidden: string[]) => pruneView(repairsView, without({ repairs: hidden }).repairs!, without({ repairs: hidden })).filters
    expect(filters([])).toEqual([{ kind: 'flags', fields: ['paid', 'urgent'], label: 'Attention' }])
    expect(filters(['paid'])).toEqual([{ kind: 'flags', fields: ['urgent'], label: 'Attention' }])
    expect(filters(['paid', 'urgent'])).toEqual([])
  })

  it("drops a url link's text that names a field the caller cannot read, so the link shows its address", () => {
    const repairsView = view<typeof repairs>('repairs').fields((r) => ({ number: r.number.format('url', { text: 'Costs {{costPrice}}' }) })).toModel()
    expect(pruneView(repairsView, all.repairs, all).fields).toEqual({ number: { format: 'url', linkText: 'Costs {{costPrice}}' } })
    const hidden = without({ repairs: ['costPrice'] })
    expect(pruneView(repairsView, hidden.repairs!, hidden).fields).toEqual({ number: { format: 'url' } })
  })

  it('drops the scan of a relation whose code the caller cannot read, and keeps the others', () => {
    const repairsView = view<typeof repairs>('repairs').fields((r) => ({ number: r.number.scan(), customerId: r.customerId.scan({ by: 'name' }) })).toModel()
    expect(pruneView(repairsView, all.repairs, all).fields).toEqual({ number: { scan: {} }, customerId: { scan: { by: 'name' } } })
    const hidden = without({ customers: ['name'] })
    expect(pruneView(repairsView, hidden.repairs!, hidden).fields).toEqual({ number: { scan: {} }, customerId: {} })
  })

  it("shows in a relation's choices' detail line only the fields the caller may read of the records offered", () => {
    const repairsView = view<typeof repairs>('repairs').fields((r) => ({ customerId: r.customerId.choices({ filter: 'name = "x"', detail: ['name', 'id'] }) })).toModel()
    expect(pruneView(repairsView, all.repairs, all).fields).toEqual({ customerId: { choices: { filter: 'name = "x"', detail: ['name', 'id'] } } })
    const nameHidden = without({ customers: ['name'] })
    // The filter names the field they cannot read: they are offered none, never every record
    expect(pruneView(repairsView, nameHidden.repairs!, nameHidden).fields).toEqual({ customerId: { choices: { detail: ['id'], unavailable: true } } })
    const named = view<typeof repairs>('repairs').fields((r) => ({ customerId: r.customerId.choices({ detail: ['name'] }) })).toModel()
    expect(pruneView(named, nameHidden.repairs!, nameHidden).fields).toEqual({ customerId: { choices: {} } })
  })

  it("keeps a relation's choices' filter and order only while they name fields the caller may read", () => {
    const ordered = view<typeof repairs>('repairs').fields((r) => ({ customerId: r.customerId.choices({ filter: 'name = {{@form.number}}', orderBy: 'id desc' }) })).toModel()
    expect(pruneView(ordered, all.repairs, all).fields).toEqual({ customerId: { choices: { filter: 'name = {{@form.number}}', orderBy: 'id desc' } } })
    const nameHidden = without({ customers: ['name'] })
    expect(pruneView(ordered, nameHidden.repairs!, nameHidden).fields).toEqual({ customerId: { choices: { orderBy: 'id desc', unavailable: true } } })
    // A filter that reads an answer of a field the caller may not read is none of theirs either
    const byForm = view<typeof repairs>('repairs').fields((r) => ({ customerId: r.customerId.choices({ filter: 'name = {{@form.costPrice}}' }) })).toModel()
    const costHidden = without({ repairs: ['costPrice'] })
    expect(pruneView(byForm, costHidden.repairs!, costHidden).fields).toEqual({ customerId: { choices: { unavailable: true } } })
    expect(pruneView(byForm, all.repairs, all).fields).toEqual({ customerId: { choices: { filter: 'name = {{@form.costPrice}}' } } })
    const byName = view<typeof repairs>('repairs').fields((r) => ({ customerId: r.customerId.choices({ orderBy: 'name desc' }) })).toModel()
    expect(pruneView(byName, nameHidden.repairs!, nameHidden).fields).toEqual({ customerId: { choices: {} } })
  })

  it("keeps a relation's choices whose filter reads a write-only field, which the caller's form holds", () => {
    const byForm = view<typeof repairs>('repairs').fields((r) => ({ customerId: r.customerId.choices({ filter: 'name = {{@form.costPrice}}' }) })).toModel()
    const costHidden = without({ repairs: ['costPrice'] })
    expect(pruneView(byForm, costHidden.repairs!, costHidden, new Set(), new Set(), new Set(['costPrice'])).fields).toEqual({ customerId: { choices: { filter: 'name = {{@form.costPrice}}' } } })
  })

  it("leaves out a link, a flow and a change rule that lead to a page the caller's roles do not give them", () => {
    const go = { kind: 'page' as const, page: 'admin-console', params: { tab: 'keys' } }
    const leading = (to: typeof go | { kind: 'page'; page: string }) =>
      view<typeof repairs>('repairs')
        .fields((r) => ({ status: r.status.onChange([{ label: 'Tell', then: [{ go: to }] }]) }))
        .actions((a) => [a.link('to', { label: 'To', to }), a.flow('open', { label: 'Open', steps: [{ go: to }] })])
        .toModel()
    const served = (written: ReturnType<typeof leading>) => pruneView(written, all.repairs, all, new Set(), new Set(), new Set(), {}, new Set(['home']))
    expect(JSON.stringify(served(leading(go)))).not.toContain('admin-console')
    for (const page of ['home', 'account']) {
      const kept = served(leading({ kind: 'page', page }))
      expect(kept.actions.map((action) => action.name)).toEqual(['to', 'open'])
      expect(kept.fields.status?.onChange).toHaveLength(1)
    }
  })

  it("keeps what a change rule asks and calls where only its go step leads nowhere for the caller", () => {
    const go = { go: { kind: 'page' as const, page: 'admin-console' } }
    const ruled = (then: FlowStep[]) => view<typeof repairs>('repairs').fields((r) => ({ status: r.status.onChange([{ label: 'Close', when: "status = 'done'", confirm: 'Close it?', fields: ['estimate'], then }]) })).toModel()
    const served = (then: FlowStep[], pages: string[], models: Record<string, ResourceModel> = all) => pruneView(ruled(then), models.repairs!, models, new Set(), new Set(), new Set(), {}, new Set(pages)).fields.status?.onChange
    const asks = { label: 'Close', when: "status = 'done'", confirm: 'Close it?', fields: ['estimate'] }
    expect(served([{ call: 'notify' }, go], [])).toEqual([{ ...asks, then: [{ call: 'notify' }] }])
    expect(served([go], [])).toEqual([asks])
    expect(served([{ call: 'notify' }, go], ['admin-console'])).toEqual([{ ...asks, then: [{ call: 'notify' }, go] }])
    // A call or a question that reads what they cannot takes the whole rule with it, whatever its go step
    const costHidden = without({ repairs: ['costPrice'] })
    expect(served([{ call: 'notify', body: { cost: '{{costPrice}}' } }, go], ['admin-console'], costHidden)).toBeUndefined()
    const estimateHidden = without({ repairs: ['estimate'] })
    expect(served([go], ['admin-console'], estimateHidden)).toBeUndefined()
  })

  it("keeps a file's siblings only through relations the caller may read, and a change rule only while its then may run", () => {
    const shown = view<typeof repairPhotos>('repair_photos').fields((r) => ({ photo: r.photo.siblings(['repairId']) })).toModel()
    expect(pruneView(shown, all.repair_photos, all).fields).toEqual({ photo: { siblings: ['repairId'] } })
    const repairHidden = without({ repair_photos: ['repairId'] })
    expect(pruneView(shown, repairHidden.repair_photos!, repairHidden).fields).toEqual({ photo: {} })
    const rule = view<typeof repairs>('repairs').fields((r) => ({ status: r.status.onChange([{ label: 'Tell', then: [{ call: 'tell', body: { cost: '{{costPrice}}' } }] }]) })).toModel()
    expect(pruneView(rule, all.repairs, all).fields.status?.onChange).toHaveLength(1)
    const costHidden = without({ repairs: ['costPrice'] })
    expect(pruneView(rule, costHidden.repairs!, costHidden).fields.status?.onChange).toBeUndefined()
  })

  it('leaves out links that read a hidden field or lead where the caller cannot go', () => {
    const repairsView = view<typeof repairs>('repairs')
      .actions((a) => [
        a.link('customer', { label: 'Customer', to: { kind: 'record', resource: 'customers', key: '{{customerId}}' } }),
        a.link('sameCustomer', { label: 'Same customer', to: { kind: 'list', resource: 'repairs', filter: 'customerId = {{customerId}}' } }),
        a.link('quote', { label: 'Quote', href: 'https://quotes.example/{{estimate}}' }),
      ])
      .toModel()
    const names = (models: Record<string, ResourceModel>) => pruneView(repairsView, models.repairs!, models).actions.map((action) => action.name)
    expect(names(all)).toEqual(['customer', 'sameCustomer', 'quote'])
    expect(names(without({ repairs: ['estimate'] }))).toEqual(['customer', 'sameCustomer'])
    expect(names(without({}, ['customers']))).toEqual(['sameCustomer', 'quote'])
    expect(names(without({ repairs: ['customerId'] }))).toEqual(['quote'])
  })

  it("keeps the addresses a record's page opens only while the caller can follow them, in order", () => {
    const customer = { kind: 'record' as const, resource: 'customers', key: '{{customerId}}' }
    const own = { kind: 'list' as const, resource: 'repairs', filter: 'number = "{{number}}"' }
    const repairsView = view<typeof repairs>('repairs').recordOpens([customer, own]).toModel()
    const opens = (models: Record<string, ResourceModel>) => pruneView(repairsView, models.repairs!, models).recordOpens
    expect(opens(all)).toEqual([customer, own])
    expect(opens(without({}, ['customers']))).toEqual([own])
    expect(opens(without({ repairs: ['customerId', 'number'] }))).toBeUndefined()
  })

  it("leaves a caller who cannot read the condition under which a record's page opens elsewhere the record's own page", () => {
    const customer = { kind: 'record' as const, resource: 'customers', key: '{{customerId}}' }
    const repairsView = view<typeof repairs>('repairs').recordOpens(customer, { when: 'paid = true' }).toModel()
    const opened = (models: Record<string, ResourceModel>) => pruneView(repairsView, models.repairs!, models)
    expect([opened(all).recordOpens, opened(all).recordOpensWhen]).toEqual([[customer], 'paid = true'])
    expect([opened(without({ repairs: ['paid'] })).recordOpens, opened(without({ repairs: ['paid'] })).recordOpensWhen]).toEqual([undefined, undefined])
    expect([opened(without({}, ['customers'])).recordOpens, opened(without({}, ['customers'])).recordOpensWhen]).toEqual([undefined, undefined])
  })

  it('keeps a create link with values beyond the fields only when the resource opens a create page', () => {
    const customersView = view<typeof customers>('customers')
      .actions((a) => [a.link('book', { label: 'Book a repair', to: { kind: 'create', resource: 'repairs', values: { owner_id: '{{id}}' } } })])
      .toModel()
    expect(pruneView(customersView, all.customers, all).actions).toEqual([])
    expect(pruneView(customersView, all.customers, all, new Set(), new Set(['repairs'])).actions.map((action) => action.name)).toEqual(['book'])
  })

  it('sends an AI action without its prompt, and leaves it out when the caller cannot read a field it reads or writes', () => {
    const repairsView = view<typeof repairs>('repairs')
      .actions((a) => [a.ai('triage', { label: 'Triage', prompt: 'How urgent is {{number}}? Cost {{estimate}}', writes: 'status' })])
      .toModel()
    const actions = (models: Record<string, ResourceModel>) => pruneView(repairsView, models.repairs!, models).actions
    expect(actions(all)).toEqual([{ name: 'triage', label: 'Triage', bulk: false, run: { kind: 'ai', writes: 'status' } }])
    expect(actions(without({ repairs: ['estimate'] }))).toEqual([])
    expect(actions(without({ repairs: ['status'] }))).toEqual([])
  })

  it('keeps a create action for a caller who may create the record with every field it sets, from fields they can read', () => {
    const repairsView = view<typeof repairs>('repairs')
      .actions((a) => [a.create('claim', { label: 'Claim', resource: 'customer_repairs', values: { repairId: '{{id}}', customerId: '{{customerId}}' } })])
      .toModel()
    const actions = (models: Record<string, ResourceModel>, creatable: Record<string, string[]>) => pruneView(repairsView, models.repairs!, models, new Set(), new Set(), new Set(), creatable).actions
    expect(actions(all, { customer_repairs: ['customerId', 'repairId'] })).toEqual(repairsView.actions)
    expect(actions(all, { customer_repairs: ['repairId'] })).toEqual([])
    expect(actions(all, {})).toEqual([])
    expect(actions(without({ repairs: ['customerId'] }), { customer_repairs: ['customerId', 'repairId'] })).toEqual([])
  })

  it("keeps an action's condition, and leaves the action out when the caller cannot read a field it reads", () => {
    const repairsView = view<typeof repairs>('repairs')
      .actions((a) => [a.update('ready', { label: 'Ready', when: "status = 'booked' AND urgent", otherwise: 'disable', reason: 'Not booked', variant: 'danger', set: { status: 'ready' } })])
      .toModel()
    const actions = (models: Record<string, ResourceModel>) => pruneView(repairsView, models.repairs!, models).actions
    expect(actions(all)).toEqual(repairsView.actions)
    expect(actions(without({ repairs: ['urgent'] }))).toEqual([])
  })

  it('keeps an action with inputs whole, and leaves it out when a choice picks records the caller cannot see', () => {
    const repairsView = view<typeof repairs>('repairs')
      .actions((a) => [
        a.update('reassign', { set: { status: 'ready' }, label: 'Reassign', inputs: (i) => [i.choice('customer', { label: 'Customer', resource: 'customers' }), i.text('reason', { label: 'Reason' })] }),
        a.update('note', { set: { status: 'ready' }, label: 'Note', inputs: (i) => [i.text('text', { label: 'Text' })] }),
      ])
      .toModel()
    const actions = (models: Record<string, ResourceModel>) => pruneView(repairsView, models.repairs!, models).actions
    expect(actions(all)).toEqual(repairsView.actions)
    expect(actions(without({}, ['customers'])).map((action) => action.name)).toEqual(['note'])
  })

  it('leaves out an action whose checklist reads its boxes from a field the caller cannot read', () => {
    const repairsView = view<typeof repairs>('repairs')
      .actions((a) => [a.update('approve', { set: { status: 'ready' }, label: 'Approve', bulk: true, inputs: (i) => [i.checklist('checked', { label: 'Checked', from: 'number' })] })])
      .toModel()
    const actions = (models: Record<string, ResourceModel>) => pruneView(repairsView, models.repairs!, models).actions
    expect(actions(all)).toEqual(repairsView.actions)
    expect(actions(without({ repairs: ['number'] }))).toEqual([])
  })

  it('keeps an update with inputs whole', () => {
    const repairsView = view<typeof repairs>('repairs')
      .actions((a) => [a.update('renumber', { label: 'Renumber', inputs: (i) => [i.text('number', { label: 'Number' })], set: { number: '{{number}}' } })])
      .toModel()
    expect(pruneView(repairsView, all.repairs, all).actions).toEqual(repairsView.actions)
  })

  it("keeps a link to a record's URL for any caller the view grants the field, and leaves it out for one it hides it from", () => {
    const repairsView = view<typeof repairs>('repairs')
      .actions((a) => [a.link('source', { label: 'View on {{host}}', href: '{{number}}' })])
      .toModel()
    const names = (models: Record<string, ResourceModel>) => pruneView(repairsView, models.repairs!, models).actions.map((action) => action.name)
    // A visitor who is not signed in reads only the number and the status, and gets the link all the same
    expect(names(without({ repairs: ['customerId', 'estimate', 'costPrice', 'bookedOn', 'urgent', 'insured', 'paid'] }, ['customers', 'repair_photos']))).toEqual(['source'])
    expect(names(without({ repairs: ['number'] }))).toEqual([])
  })

  it("leaves out a card's flags the caller cannot read", () => {
    const flagged = view<typeof repairs>('repairs').list((r, d) => ({ columns: [r.number], displays: [d.cards({ flags: [r.urgent, r.insured] })] })).toModel(repairs.toModel())
    const hidden = without({ repairs: ['insured'] })
    expect(pruneView(flagged, hidden.repairs!, hidden).list?.displays).toEqual([{ kind: 'cards', name: 'cards', flags: ['urgent'] }])
  })

  it("keeps a cards display's grid sizes", () => {
    const sized = view<typeof repairs>('repairs').list((r, d) => ({ columns: [r.number], displays: [d.cards({ title: r.number }, { minWidth: 320, gap: 24 })] })).toModel(repairs.toModel())
    const hidden = without({})
    expect(pruneView(sized, hidden.repairs!, hidden).list?.displays).toEqual([{ kind: 'cards', name: 'cards', title: 'number', minWidth: 320, gap: 24 }])
  })

  it("leaves out a card's amount and footer fields the caller cannot read", () => {
    const footed = view<typeof repairs>('repairs').list((r, d) => ({ columns: [r.number], displays: [d.cards({ amount: [r.costPrice, r.number], footer: [r.status, r.insured] })] })).toModel(repairs.toModel())
    const hidden = without({ repairs: ['costPrice', 'insured'] })
    expect(pruneView(footed, hidden.repairs!, hidden).list?.displays).toEqual([{ kind: 'cards', name: 'cards', amount: ['number'], footer: ['status'] }])
  })

  it("prunes a named list's columns, widgets and chart as the view's own", () => {
    const named = view<typeof repairs>('repairs')
      .namedList('costs', (v) =>
        v
          .names({ singular: 'Cost', plural: 'Costs' })
          .list((r) => ({ columns: [r.number, r.costPrice], sort: [[r.costPrice, 'desc']] }))
          .filters((r, w) => [w.range(r.costPrice), w.facets(r.status)])
          .chart((r) => ({ field: r.costPrice, range: '30d', granularity: 'day' })),
      )
      .toModel()
    const hidden = without({ repairs: ['costPrice'] })
    const [pruned] = pruneView(named, hidden.repairs!, hidden).lists!
    expect(JSON.stringify(pruned)).not.toContain('costPrice')
    expect(pruned).toMatchObject({ name: 'costs', list: { columns: ['number'] }, filters: [{ kind: 'facets', field: 'status' }] })
    expect(pruneView(named, all.repairs, all)).toEqual(named)
  })

  it('keeps a derived title whose fields the caller reads, and keeps it naming none when they cannot read one', () => {
    const derived = view<typeof repairs>('repairs').titleFrom((r) => r.costPrice).toModel()
    expect(pruneView(derived, all.repairs, all).titleFrom).toEqual({ reader: 'costPrice', fields: ['costPrice'] })
    const hidden = without({ repairs: ['costPrice'] })
    const pruned = pruneView(derived, hidden.repairs!, hidden)
    expect(pruned.titleFrom).toEqual({ fields: [], unreadable: true })
    expect(JSON.stringify(pruned)).not.toContain('costPrice')
  })

  it('keeps a sidebar group without a status unless its order or filter names a hidden field', () => {
    const titles = view<typeof repairs>('repairs').nav({ recent: { orderBy: 'number asc' } }).toModel()
    const byCost = view<typeof repairs>('repairs').nav({ recent: { orderBy: 'costPrice desc' } }).toModel()
    const hidden = without({ repairs: ['costPrice'] })
    expect(pruneView(titles, hidden.repairs!, hidden).nav).toEqual({ recent: { orderBy: 'number asc' } })
    expect(pruneView(byCost, hidden.repairs!, hidden).nav).toEqual({})
  })

  it('keeps a sidebar group filtered through related records unless the caller cannot read those', () => {
    const joined = view<typeof repairs>('repairs').nav({ recent: { filter: 'NOT related(customerId, customer_repairs.customerId)', orderBy: 'number asc' } }).toModel()
    expect(pruneView(joined, all.repairs, all).nav).toEqual(joined.nav)
    const gone = without({}, ['customer_repairs'])
    expect(pruneView(joined, gone.repairs!, gone).nav).toEqual({})
    const hidden = without({ customer_repairs: ['customerId'] })
    expect(pruneView(joined, hidden.repairs!, hidden).nav).toEqual({})
  })

  it('drops an opening filter the caller cannot read, and a named list with it', () => {
    const joined = 'NOT related(customerId, customer_repairs.customerId)'
    const filtered = (filter: string) =>
      view<typeof repairs>('repairs')
        .list((r) => ({ columns: [r.number], filter }))
        .namedList('some', (v) => v.names({ singular: 'Repair', plural: 'Some' }).list((r) => ({ columns: [r.number], filter })))
        .namedList('every', (v) => v.names({ singular: 'Repair', plural: 'Every' }).list((r) => ({ columns: [r.number] })))
        .toModel()
    for (const [filter, models] of [[joined, without({}, ['customer_repairs'])], [joined, without({ customer_repairs: ['customerId'] })], ['costPrice > 5', without({ repairs: ['costPrice'] })]] as const) {
      const written = filtered(filter)
      expect(pruneView(written, all.repairs, all)).toEqual(written)
      const pruned = pruneView(written, models.repairs!, models)
      expect(pruned.list).toEqual({ columns: ['number'] })
      expect(pruned.lists!.map((named) => named.name)).toEqual(['every'])
    }
  })

  it('keeps a sidebar group whose status field is hidden, its records without dots', () => {
    const dotted = view<typeof repairs>('repairs').nav({ recent: { status: 'costPrice', tones: { 0: 'danger' }, pulse: ['0'], orderBy: 'number asc', limit: 5 } }).toModel()
    const hidden = without({ repairs: ['costPrice'] })
    expect(pruneView(dotted, hidden.repairs!, hidden).nav).toEqual({ recent: { orderBy: 'number asc', limit: 5 } })
    expect(pruneView(dotted, all.repairs, all).nav).toEqual(dotted.nav)
  })

  it('keeps a start record unless its filter or order names a hidden field', () => {
    const cheap = view<typeof repairs>('repairs').nav({ start: { filter: 'number = "R-1"' } }).toModel()
    const byCost = view<typeof repairs>('repairs').nav({ start: { filter: 'number = "R-1"', orderBy: 'costPrice desc' } }).toModel()
    const hidden = without({ repairs: ['costPrice'] })
    expect(pruneView(cheap, hidden.repairs!, hidden).nav).toEqual({ start: { filter: 'number = "R-1"' } })
    expect(pruneView(byCost, hidden.repairs!, hidden).nav).toEqual({})
    expect(pruneView(byCost, all.repairs, all).nav).toEqual(byCost.nav)
  })

  it("keeps the sidebar entry's create link, for the admin to offer to whoever may create", () => {
    const labelled = view<typeof repairs>('repairs').nav({ create: { label: 'Book a repair' } }).toModel()
    expect(pruneView(labelled, all.repairs, all).nav).toEqual({ create: { label: 'Book a repair' } })
    expect(pruneView(view<typeof repairs>('repairs').nav({ create: true }).toModel(), all.repairs, all).nav).toEqual({ create: true })
  })

  it('never sends a hidden field, wherever a view names it: lists, displays and sections', () => {
    const everywhere = view<typeof repairs>('repairs')
      .title((r) => r.costPrice)
      .titleBadge((r) => r.costPrice)
      .searchResult((r) => ({ title: [r.number, r.costPrice], subtitle: r.costPrice }))
      .nav({ recent: { status: 'costPrice', tones: {} } })
      .fields((r) => ({ costPrice: r.costPrice.label('Cost price'), number: r.number.label('Number') }))
      .list((r, d) => ({
        columns: [r.number, r.costPrice],
        sort: [[r.costPrice, 'desc'], [r.bookedOn, 'asc']],
        search: [r.number, r.costPrice],
        displays: [
          d.cards({ title: r.number, subtitle: r.costPrice, badge: r.status, meta: [r.costPrice, r.bookedOn] }),
        ],
      }))
      .filters((r, w) => [w.range(r.costPrice), w.facets(r.status)])
      .chart((r) => ({ field: r.costPrice, range: '30d', granularity: 'day' }))
      .layout((r) => [
        l.section('Repair', [r.number, r.costPrice]),
        l.section('Money', [r.costPrice]),
        l.sidebar([r.status, r.costPrice]),
      ])
      .actions((a) => [
        a.update('zero', { label: 'Zero', set: { costPrice: 0 } }),
        a.link('cheaper', { label: 'Cheaper', to: { kind: 'list', resource: 'repairs', filter: 'costPrice < {{costPrice}}' } }),
        a.link('quote', { label: 'Quote', href: 'https://quotes.example/{{costPrice}}' }),
        a.update('ready', { label: 'Ready', set: { status: 'ready' } }),
      ])
      .toModel()
    const hidden = without({ repairs: ['costPrice'] })
    const pruned = pruneView(everywhere, hidden.repairs!, hidden)
    expect(JSON.stringify(pruned)).not.toContain('costPrice')
    expect(pruned.list).toEqual({
      columns: ['number'],
      sort: [['bookedOn', 'asc']],
      search: ['number'],
      displays: [
        { kind: 'cards', name: 'cards', title: 'number', badge: 'status', meta: ['bookedOn'] },
      ],
    })
    expect(pruned.layout.map((item) => item.kind)).toEqual(['section', 'sidebar'])
    expect(pruned.actions.map((action) => action.name)).toEqual(['ready'])
    expect(pruneView(everywhere, all.repairs, all)).toEqual(everywhere)
  })

  it("keeps a cards display's photos only for a caller who can list them", () => {
    const photos = { resource: 'repair_photos', field: 'repairId', image: 'photo', sort: 'position' }
    const withPhotos = view<typeof repairs>('repairs').list((r, d) => ({ columns: [r.number], displays: [d.cards({ title: r.number }, { photos })] })).toModel()
    const cards = (models: Record<string, ResourceModel>) => pruneView(withPhotos, models.repairs!, models).list?.displays
    expect(cards(all)).toEqual([{ kind: 'cards', name: 'cards', title: 'number', photos }])
    expect(cards(without({ repair_photos: ['photo'] }))).toEqual([{ kind: 'cards', name: 'cards', title: 'number' }])
    expect(cards(without({ repair_photos: ['repairId'] }))).toEqual([{ kind: 'cards', name: 'cards', title: 'number' }])
    expect(cards(without({}, ['repair_photos']))).toEqual([{ kind: 'cards', name: 'cards', title: 'number' }])
  })

  it("keeps a gallery's image and photos as far as the caller can load them, and leaves out one with neither", () => {
    const photos = { resource: 'repair_photos', field: 'repairId', image: 'photo', sort: 'position' }
    const written = view<typeof repairs>('repairs').recordMode('read').helpWhen('editing').layout((r) => [l.section('Repair', [r.status], { help: 'As booked', helpWhen: 'always', presentation: 'facts' })]).toModel()
    // The repair's own picture stands in for a file field: pruning reads only whether the caller may see it
    written.layout = [...written.layout, { kind: 'gallery', title: 'Photos', image: 'costPrice', photos }]
    const galleries = (models: Record<string, ResourceModel>) => pruneView(written, models.repairs!, models).layout.filter((item) => item.kind === 'gallery')
    expect(pruneView(written, all.repairs, all)).toEqual(written)
    expect(galleries(without({ repairs: ['costPrice'] }))).toEqual([{ kind: 'gallery', title: 'Photos', photos }])
    expect(galleries(without({ repair_photos: ['photo'] }))).toEqual([{ kind: 'gallery', title: 'Photos', image: 'costPrice' }])
    expect(galleries(without({ repairs: ['costPrice'] }, ['repair_photos']))).toEqual([])
  })

  it('keeps a related section but drops the relation its rows open when the caller cannot read it', () => {
    const written = view<typeof customers>('customers')
      .layout(() => [l.related('Repairs', { resource: 'customer_repairs', field: 'customerId', open: 'repairId' })])
      .toModel()
    const related = (models: Record<string, ResourceModel>) => pruneView(written, models.customers!, models).layout
    expect(related(all)).toEqual(written.layout)
    expect(related(without({ customer_repairs: ['repairId'] }))).toEqual([{ kind: 'related', title: 'Repairs', resource: 'customer_repairs', field: 'customerId' }])
    expect(related(without({}, ['repairs']))).toEqual([{ kind: 'related', title: 'Repairs', resource: 'customer_repairs', field: 'customerId' }])
  })

  it("keeps compact cards but drops the time and tone fields the caller cannot read", () => {
    const written = view<typeof customers>('customers')
      .layout(() => [l.related('Repairs', { resource: 'repairs', field: 'customerId', presentation: 'compact', time: 'bookedOn', tone: 'status' })])
      .toModel()
    const related = (models: Record<string, ResourceModel>) => pruneView(written, models.customers!, models).layout
    expect(related(all)).toEqual(written.layout)
    expect(related(without({ repairs: ['bookedOn', 'status'] }))).toEqual([{ kind: 'related', title: 'Repairs', resource: 'repairs', field: 'customerId', presentation: 'compact' }])
  })

  it('keeps a related section but drops its row button when the caller cannot read a field it names or go where it leads', () => {
    const button = { label: 'Open {{repairId}}', to: { kind: 'record' as const, resource: 'repairs', key: '{{repairId}}', tab: 'Work' } }
    const written = view<typeof customers>('customers')
      .layout(() => [l.related('Repairs', { resource: 'customer_repairs', field: 'customerId', button })])
      .toModel()
    const related = (models: Record<string, ResourceModel>) => pruneView(written, models.customers!, models).layout
    expect(related(all)).toEqual(written.layout)
    expect(related(without({ customer_repairs: ['repairId'] }))).toEqual([{ kind: 'related', title: 'Repairs', resource: 'customer_repairs', field: 'customerId' }])
    expect(related(without({}, ['repairs']))).toEqual([{ kind: 'related', title: 'Repairs', resource: 'customer_repairs', field: 'customerId' }])
    const choices = view<typeof customers>('customers')
      .layout(() => [l.related('Repairs', { resource: 'customer_repairs', field: 'customerId', button: [{ label: 'Repair', href: '{{repairId}}' }, button] })])
      .toModel()
    const noRepairs = without({}, ['repairs'])
    expect(pruneView(choices, noRepairs.customers!, noRepairs).layout).toEqual([{ kind: 'related', title: 'Repairs', resource: 'customer_repairs', field: 'customerId', button: [{ label: 'Repair', href: '{{repairId}}' }] }])
  })

  it("keeps a chart's series the caller can read, and leaves out one they cannot place or draw", () => {
    const samples = resource('repair_samples')
      .table('repair_samples')
      .fields({ id: f.integer(), repairId: f.relation('repairs').filterable(), at: f.timestamp().filterable(), heat: f.integer(), load: f.decimal({ precision: 5, scale: 2 }) })
      .primaryKey((r) => r.id)
      .toModel()
    const written = view<typeof repairs>('repairs').layout(() => [l.chart('Usage', { resource: 'repair_samples', field: 'repairId', at: 'at', series: ['heat', 'load'] })]).toModel()
    const charts = (hidden: string[]) => {
      const models = { ...all, repair_samples: restrictModel(samples, { readableFields: Object.keys(samples.fields).filter((name) => !hidden.includes(name)), writableFields: { create: [], update: [] } }) }
      return pruneView(written, models.repairs, models).layout
    }
    expect(charts([])).toEqual(written.layout)
    expect(charts(['heat'])).toEqual([{ kind: 'chart', title: 'Usage', resource: 'repair_samples', field: 'repairId', at: 'at', series: ['load'] }])
    expect(charts(['heat', 'load'])).toEqual([])
    expect(charts(['at'])).toEqual([])
    expect(charts(['repairId'])).toEqual([])
  })

  it('keeps a trend for a caller who can read the records, their relation to the record and their date', () => {
    const samples = resource('repair_samples')
      .table('repair_samples')
      .fields({ id: f.integer(), repairId: f.relation('repairs').filterable(), at: f.timestamp().filterable() })
      .primaryKey((r) => r.id)
      .toModel()
    const written = view<typeof repairs>('repairs').layout(() => [l.trend('Per week', { resource: 'repair_samples', field: 'repairId', at: 'at', range: '90d', granularity: 'week' })]).toModel()
    const trends = (hidden: string[], unreadable: string[] = []) => {
      const restricted = restrictModel(samples, { readableFields: Object.keys(samples.fields).filter((name) => !hidden.includes(name)), writableFields: { create: [], update: [] } })
      const models = { ...all, ...(!unreadable.includes('repair_samples') && { repair_samples: restricted }) }
      return pruneView(written, models.repairs, models).layout
    }
    expect(trends([])).toEqual(written.layout)
    expect(trends(['at'])).toEqual([])
    expect(trends(['repairId'])).toEqual([])
    expect(trends([], ['repair_samples'])).toEqual([])
  })

  it("keeps a repair's conversation for a caller who can read its messages, and its box for one who can write them", () => {
    const notes = resource('repair_notes')
      .table('repair_notes')
      .fields({ id: f.integer(), repairId: f.relation('repairs').filterable(), author: f.text(), at: f.timestamp().sortable(), body: f.text() })
      .primaryKey((r) => r.id)
      .toModel()
    const written = view<typeof repairs>('repairs')
      .layout(() => [l.thread('Notes', { resource: 'repair_notes', field: 'repairId', sender: 'author', time: 'at', text: 'body' }), l.composer({ resource: 'repair_notes', field: 'repairId', text: 'body' })])
      .toModel()
    const layout = (hidden: string[], create = Object.keys(notes.fields), update: string[] = []) => {
      const readableFields = Object.keys(notes.fields).filter((name) => !hidden.includes(name))
      const models = { ...all, repair_notes: restrictModel(notes, { readableFields, writableFields: { create, update } }) }
      return pruneView(written, models.repairs, models, new Set(), new Set(), new Set(), { repair_notes: create }).layout.map((item) => item.kind)
    }
    expect(layout([])).toEqual(['thread', 'composer'])
    expect(layout([], [])).toEqual(['thread'])
    // Writing a message's fields on update only creates none
    expect(layout([], [], ['repairId', 'body'])).toEqual(['thread'])
    expect(layout([], ['body'], ['repairId'])).toEqual(['thread'])
    // A write-only text or relation still lets the caller create a message
    expect(layout(['body'])).toEqual(['composer'])
    expect(layout(['repairId'])).toEqual(['composer'])
    expect(layout(['at'])).toEqual(['composer'])
  })

  it("drops a conversation's status line and working indicator for a caller who cannot read what they name", () => {
    const notes = resource('repair_notes')
      .table('repair_notes')
      .fields({ id: f.integer(), repairId: f.relation('repairs').filterable(), author: f.text(), at: f.timestamp().sortable(), body: f.text(), state: f.text() })
      .primaryKey((r) => r.id)
      .toModel()
    const written = view<typeof repairs>('repairs')
      .layout(() => [l.thread('Notes', { resource: 'repair_notes', field: 'repairId', sender: 'author', time: 'at', text: 'body', status: 'state', working: "number = 'R1'" })])
      .toModel()
    const thread = (hidden: Record<string, string[]>) => {
      const models: Record<string, ResourceModel> = { ...without({ repairs: hidden.repairs ?? [] }), repair_notes: restrictModel(notes, { readableFields: Object.keys(notes.fields).filter((name) => !hidden.repair_notes?.includes(name)), writableFields: { create: [], update: [] } }) }
      const [item] = pruneView(written, models.repairs!, models).layout
      return item?.kind === 'thread' ? { status: item.status, working: item.working } : item
    }
    expect(thread({})).toEqual({ status: 'state', working: "number = 'R1'" })
    expect(thread({ repair_notes: ['state'], repairs: ['number'] })).toEqual({ status: undefined, working: undefined })
  })

  it("drops a conversation's tool calls for a caller who cannot read them, and what of each they cannot read", () => {
    const notes = resource('repair_notes')
      .table('repair_notes')
      .fields({ id: f.integer(), repairId: f.relation('repairs').filterable(), author: f.text(), at: f.timestamp().sortable(), body: f.text() })
      .primaryKey((r) => r.id)
      .toModel()
    const toolCalls = resource('repair_calls')
      .table('repair_calls')
      .fields({ id: f.integer(), repairId: f.relation('repairs').filterable(), tool: f.text(), at: f.timestamp().sortable(), state: f.enum(['done', 'error', 'running']), input: f.json(), output: f.json(), failure: f.text() })
      .primaryKey((r) => r.id)
      .toModel()
    const calls = { resource: 'repair_calls', field: 'repairId', name: 'tool', time: 'at', status: 'state', input: 'input', result: 'output', error: 'failure' }
    const written = view<typeof repairs>('repairs').layout(() => [l.thread('Notes', { resource: 'repair_notes', field: 'repairId', sender: 'author', time: 'at', text: 'body', calls })]).toModel()
    const kept = (hidden: string[], unreadable = false) => {
      const readableFields = Object.keys(toolCalls.fields).filter((name) => !hidden.includes(name))
      const models: Record<string, ResourceModel> = { ...all, repair_notes: notes, ...(!unreadable && { repair_calls: restrictModel(toolCalls, { readableFields, writableFields: { create: [], update: [] } }) }) }
      const [item] = pruneView(written, models.repairs!, models).layout
      return item?.kind === 'thread' ? item.calls : item
    }
    expect(kept([])).toEqual(calls)
    expect(kept(['input', 'failure'])).toEqual({ resource: 'repair_calls', field: 'repairId', name: 'tool', time: 'at', status: 'state', result: 'output' })
    expect(kept(['state'])).toBeUndefined()
    expect(kept(['repairId'])).toBeUndefined()
    expect(kept([], true)).toBeUndefined()
  })

  it('keeps hideEmpty and a record condition, and leaves out an item whose condition names a field the caller cannot read', () => {
    const written = view<typeof repairs>('repairs')
      .layout((r) => [l.section('Paid', [r.status], { when: 'paid = true' }), l.sidebar([r.number], { when: 'paid = true' }), l.related('Photos', { resource: 'repair_photos', field: 'repairId', when: 'paid = true', hideEmpty: true })])
      .toModel()
    expect(pruneView(written, all.repairs, all).layout).toEqual(written.layout)
    const hidden = without({ repairs: ['paid'] })
    expect(pruneView(written, hidden.repairs!, hidden).layout).toEqual([])
  })

  it("keeps a field's change rules the caller can read, and drops one whose condition or fields they cannot", () => {
    const written = view<typeof repairs>('repairs')
      .fields((r) => ({ status: r.status.onChange([{ label: 'Paid?', when: 'paid = true', fields: ['number'] }, { label: 'Note', fields: ['estimate'] }]) }))
      .toModel()
    expect(pruneView(written, all.repairs, all).fields.status?.onChange?.map((rule) => rule.label)).toEqual(['Paid?', 'Note'])
    const hidden = without({ repairs: ['paid'] })
    expect(pruneView(written, hidden.repairs!, hidden).fields.status?.onChange?.map((rule) => rule.label)).toEqual(['Note'])
  })

  it('prunes a group by what it holds, and drops one left empty', () => {
    const written = view<typeof customers>('customers')
      .layout(() => [l.group('More', [l.related('Repairs', { resource: 'customer_repairs', field: 'customerId' })], { collapsed: true })])
      .toModel()
    const layout = (models: Record<string, ResourceModel>) => pruneView(written, models.customers!, models).layout
    expect(layout(all)).toEqual(written.layout)
    expect(layout(without({}, ['customer_repairs']))).toEqual([])
  })

  it("keeps a tab's condition and address, and leaves out a tab whose condition names a field the caller cannot read", () => {
    const written = view<typeof repairs>('repairs')
      .layout((r) => [l.tab('Repair', [l.section('Repair', [r.status])]), l.tab('Paid', [l.section('Paid', [r.number])], { when: 'paid = true', param: 'view', value: 'paid' })])
      .toModel()
    expect(pruneView(written, all.repairs, all).layout).toEqual(written.layout)
    const hidden = without({ repairs: ['paid'] })
    expect(pruneView(written, hidden.repairs!, hidden).layout).toEqual([written.layout[0]])
  })

  it('prunes a tab by what it holds, and drops one left empty', () => {
    const written = view<typeof customers>('customers')
      .layout(() => [l.tab('Work', [l.related('Repairs', { resource: 'customer_repairs', field: 'customerId' })])])
      .toModel()
    const layout = (models: Record<string, ResourceModel>) => pruneView(written, models.customers!, models).layout
    expect(layout(all)).toEqual(written.layout)
    expect(layout(without({}, ['customer_repairs']))).toEqual([])
  })

  it('keeps when every layout item shows', () => {
    const photos = { resource: 'repair_photos', field: 'repairId', image: 'photo', sort: 'position' }
    const written = view<typeof repairs>('repairs')
      .fields((r) => ({ estimate: r.estimate.when('editing') }))
      .layout((r) => [
        l.section('Repair', [r.status], { when: 'reading' }),
        l.sidebar([r.number], { when: 'editing' }),
        l.related('Photos', { resource: 'repair_photos', field: 'repairId', when: 'editing' }),
        l.gallery('Gallery', { photos, when: 'reading' }),
        l.map('Where', { latitude: r.estimate, longitude: r.costPrice, when: 'always' }),
      ])
      .toModel()
    expect(pruneView(written, all.repairs, all)).toEqual(written)
  })

  it('leaves out a map whose position the caller cannot read', () => {
    const mapped = view<typeof repairs>('repairs').layout((r) => [l.map('Where', { latitude: r.estimate, longitude: r.costPrice, zoom: 12, sidebar: true }), l.section('Repair', [r.status])]).toModel()
    expect(pruneView(mapped, all.repairs, all).layout).toEqual(mapped.layout)
    const hidden = without({ repairs: ['costPrice'] })
    expect(pruneView(mapped, hidden.repairs!, hidden).layout).toEqual([{ kind: 'section', title: 'Repair', fields: ['status'] }])
  })

  it('keeps a map display\'s approximate positions only as far as the caller can read the fields that state them', () => {
    const mapped = view<typeof repairs>('repairs')
      .list((r, d) => ({ columns: [r.number], displays: [d.map({ latitude: r.estimate, longitude: r.costPrice, exact: r.insured, radius: r.estimate }, { defaultRadius: 100 })] }))
      .toModel()
    const displays = (models: Record<string, ResourceModel>) => pruneView(mapped, models.repairs!, models).list?.displays
    expect(displays(all)).toEqual([{ kind: 'map', name: 'map', latitude: 'estimate', longitude: 'costPrice', exact: 'insured', radius: 'estimate', defaultRadius: 100 }])
    expect(displays(without({ repairs: ['insured'] }))).toEqual([{ kind: 'map', name: 'map', latitude: 'estimate', longitude: 'costPrice', radius: 'estimate', defaultRadius: 100 }])
  })

  it('keeps a board for a caller who can read its columns, its card without the fields they cannot, and opens the table without it', () => {
    const board = view<typeof repairs>('repairs')
      .list((r, d) => ({ columns: [r.number], displays: [d.board({ by: r.status, title: r.number, meta: [r.costPrice, r.bookedOn] })], default: 'board' }))
      .toModel()
    const list = (models: Record<string, ResourceModel>) => pruneView(board, models.repairs!, models).list
    expect(list(without({ repairs: ['costPrice'] }))).toEqual({ columns: ['number'], displays: [{ kind: 'board', name: 'board', by: 'status', title: 'number', meta: ['bookedOn'] }], default: 'board' })
    expect(list(without({ repairs: ['status'] }))).toEqual({ columns: ['number'] })
  })

  it('keeps a calendar for a caller who can read its start, its event without a title they cannot read, and opens the table without it', () => {
    const calendar = view<typeof repairs>('repairs')
      .list((r, d) => ({ columns: [r.number], displays: [d.calendar({ start: r.bookedOn, title: r.costPrice })], default: 'calendar' }))
      .toModel()
    const list = (models: Record<string, ResourceModel>) => pruneView(calendar, models.repairs!, models).list
    expect(list(without({ repairs: ['costPrice'] }))).toEqual({ columns: ['number'], displays: [{ kind: 'calendar', name: 'calendar', start: 'bookedOn' }], default: 'calendar' })
    expect(list(without({ repairs: ['bookedOn'] }))).toEqual({ columns: ['number'] })
  })

  it('keeps a timeline for a caller who can read its start, in one lane when they cannot read its group', () => {
    const timeline = view<typeof repairs>('repairs')
      .list((r, d) => ({ columns: [r.number], displays: [d.timeline({ start: r.bookedOn, group: r.status })] }))
      .toModel()
    const list = (models: Record<string, ResourceModel>) => pruneView(timeline, models.repairs!, models).list
    expect(list(without({ repairs: ['status'] }))).toEqual({ columns: ['number'], displays: [{ kind: 'timeline', name: 'timeline', start: 'bookedOn' }] })
    expect(list(without({ repairs: ['bookedOn'] }))).toEqual({ columns: ['number'] })
  })

  it("keeps the details of a record's lines that the caller can read", () => {
    const parts = resource('parts').table('parts').fields({ id: f.integer(), repair_id: f.relation('repairs').filterable(), position: f.integer().sortable(), note: f.text(), cost: f.text() }).primaryKey((r) => r.id).position((r) => r.position, { within: (r) => r.repair_id }).toModel()
    const written = view<typeof repairs>('repairs').layout(() => [l.related('Parts', { resource: 'parts', field: 'repair_id', lines: { details: ['note', 'cost'] } })]).toModel()
    const served = (...hidden: string[]) => {
      const models = { ...all, parts: { ...parts, fields: Object.fromEntries(Object.entries(parts.fields).filter(([name]) => !hidden.includes(name))) } }
      const [item] = pruneView(written, models.repairs, models).layout
      return item?.kind === 'related' && item.lines
    }
    expect(served()).toEqual({ details: ['note', 'cost'] })
    expect(served('cost')).toEqual({ details: ['note'] })
    expect(served('note', 'cost')).toBe(true)
    // One the caller may write but not read goes alone, and the lines stay
    const models = { ...all, parts: { ...parts, fields: { ...parts.fields, cost: { ...parts.fields.cost!, sensitive: true as const, writeOnly: true as const } } } }
    expect(pruneView(written, models.repairs, models).layout).toEqual([expect.objectContaining({ kind: 'related', lines: { details: ['note'] } })])
  })
})

describe('prunePageDestinations', () => {
  it('keeps a record, create or edit destination on a page the caller may open, and leaves out one on a page they may not', () => {
    const opensPage = (page: string) => view<typeof repairs>('repairs').recordOpens({ kind: 'page', page }).createOpens({ kind: 'page', page }).editOpens({ kind: 'page', page }).toModel()
    const pages = new Set(['workshop'])
    const kept = prunePageDestinations(opensPage('workshop'), pages)
    expect(kept.recordOpens).toEqual([{ kind: 'page', page: 'workshop' }])
    expect(kept.createOpens).toEqual({ kind: 'page', page: 'workshop' })
    expect(kept.editOpens).toEqual({ kind: 'page', page: 'workshop' })
    const refused = prunePageDestinations(opensPage('payroll'), pages)
    expect(refused.recordOpens).toBeUndefined()
    expect(refused.createOpens).toBeUndefined()
    expect(refused.editOpens).toBeUndefined()
  })

  it('keeps a destination that is not a page', () => {
    const repairsView = view<typeof repairs>('repairs').createOpens({ kind: 'list', resource: 'repairs' }).toModel()
    expect(prunePageDestinations(repairsView, new Set()).createOpens).toEqual({ kind: 'list', resource: 'repairs' })
  })
})
