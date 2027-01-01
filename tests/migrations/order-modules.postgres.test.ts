import { sql } from 'kysely'
import { beforeAll, describe, expect, it } from 'vitest'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import { ofMyCompanies, roles, serve, setupTimeoutMs } from './business-modules-support'

const ready = await postgresTemplateReady('empty')

// A contact of a company reads its quotes, orders and invoices, and no drafts.
const portalRoles = {
  ...roles,
  customer: [
    ...['quotes', 'orders', 'invoices'].map((name) => ({ [`${name}.read`]: { filter: `status != "draft" AND ${ofMyCompanies('company_id')}` } })),
    'quote_lines.read', 'order_lines.read', 'invoice_lines.read',
  ],
  // Makes orders and invoices, and reads only some of the quotes and orders they could come from.
  clerk: [
    { 'quotes.read': { filter: 'status = "sent"' } }, { 'orders.read': { filter: 'status = "confirmed"' } }, 'invoices.read',
    'quote_lines.read', 'order_lines.read', 'invoice_lines.read', 'orders.create', 'orders.update', 'invoices.create',
  ],
}

type App = Awaited<ReturnType<typeof serve>>
type Caller = Awaited<ReturnType<App['as']>>

const creator = (caller: Caller) => async (resource: string, body: object) => {
  const made = await caller(resource, body)
  expect(made.status, JSON.stringify(made.body)).toBe(201)
  return made.body
}

describe.skipIf(!ready)('quotes and orders with what links them to invoices, on Postgres', () => {
  let app: App
  let books: Caller
  let create: ReturnType<typeof creator>
  beforeAll(async () => {
    app = await serve('contacts(), products(), financials({ quotes: true, orders: true, invoices: true })', portalRoles)
    books = await app.as('books')
    create = creator(books)
    await create('tax_rates', { name: 'Standard', rate: '21', is_default: true })
    return () => app.stop()
  }, setupTimeoutMs)

  const company = (name: string) => create('companies', { name, country_code: 'NL', city: 'Utrecht' })
  const quote = (companyId: string, values: object = {}) => create('quotes', { company_id: companyId, issued_at: '2026-10-01', valid_until: '2026-10-31', currency_code: 'EUR', ...values })
  const order = (companyId: string, values: object = {}) => create('orders', { company_id: companyId, currency_code: 'EUR', ...values })
  const read = async (path: string) => (await books(path)).body
  const linesOf = async (kind: 'quote' | 'order' | 'invoice', id: string) =>
    (await read(`${kind}_lines?filter=${kind}_id=${id}&order_by=position`)).items.map(({ position, product_id, description, quantity, unit_price }: Record<string, unknown>) => [position, product_id, description, quantity, unit_price])
  const run = async (path: string, action: string, inputs: object = {}) => {
    const made = await books(`${path}:create`, { action, inputs })
    expect(made.status, JSON.stringify(made.body)).toBe(201)
    return made.body
  }

  it('numbers quotes and orders in series of their own and keeps their totals in step with the lines', async () => {
    const { id } = await company('Acme')
    const offer = await quote(id)
    expect(offer).toMatchObject({ number: 'QUO-2026-000001', status: 'draft', vat_rate: '21.00', total: '0.00' })
    expect((await order(id)).number).toMatch(/^SO-\d{4}-000001$/)
    await create('quote_lines', { quote_id: offer.id, position: 1, description: 'Boiler', quantity: 2, unit_price: '50' })
    expect(await read(`quotes/${offer.id}`)).toMatchObject({ subtotal: '100.00', vat: '21.00', total: '121.00' })
    expect((await books(`quotes/${offer.id}`, { vat_rate: '9' }, 'PATCH')).body).toMatchObject({ tax_rate_id: null, total: '109.00' })
  })

  it('carries an accepted quote with its lines into an order, and the order into an invoice', async () => {
    const { id } = await company('Bolt')
    const person = await create('people', { company_id: id, first_name: 'Bo', last_name: 'Bolt' })
    const category = await create('categories', { name: 'Heating', slug: 'heating' })
    const boiler = await create('products', { category_id: category.id, sku: 'B1', name: 'Boiler', price: '900', currency_code: 'EUR' })
    const offer = await quote(id, { person_id: person.id, vat_rate: '9', notes: 'Call first' })
    await create('quote_lines', { quote_id: offer.id, position: 1, product_id: boiler.id, description: 'Boiler', quantity: 1, unit_price: '900' })
    await create('quote_lines', { quote_id: offer.id, position: 2, description: 'Fitting', quantity: 3, unit_price: '60.50' })
    const lines = [[1, boiler.id, 'Boiler', 1, '900.00'], [2, null, 'Fitting', 3, '60.50']]

    expect((await books(`quotes/${offer.id}:create`, { action: 'create_order', inputs: {} })).status).toBe(409)
    for (const status of ['sent', 'accepted']) expect((await books(`quotes/${offer.id}`, { status }, 'PATCH')).status).toBe(200)
    const { id: orderId } = await run(`quotes/${offer.id}`, 'create_order')
    expect(await read(`orders/${orderId}`)).toMatchObject({ quote_id: offer.id, company_id: id, person_id: person.id, notes: 'Call first', vat_rate: '9.00', subtotal: '1081.50', total: '1178.84' })
    expect(await linesOf('order', orderId)).toEqual(lines)

    expect((await books(`orders/${orderId}`, { status: 'confirmed' }, 'PATCH')).status).toBe(200)
    const { id: invoiceId } = await run(`orders/${orderId}`, 'create_invoice', { issued_at: '2026-11-01', due_at: '2026-12-01' })
    expect(await read(`invoices/${invoiceId}`)).toMatchObject({ order_id: orderId, company_id: id, vat_rate: '9.00', total: '1178.84' })
    expect((await sql`select issued_at::text, due_at::text from sales.invoices where id = ${invoiceId}`.execute(app.database.db)).rows).toEqual([{ issued_at: '2026-11-01', due_at: '2026-12-01' }])
    expect(await linesOf('invoice', invoiceId)).toEqual(lines)
  })

  it('charges no VAT on what comes from an order without, and keeps the lines an invoice brings itself', async () => {
    const { id } = await company('Crow')
    const sold = await order(id)
    await create('order_lines', { order_id: sold.id, position: 1, description: 'All of it', quantity: 1, unit_price: '100' })
    await books(`orders/${sold.id}`, { tax_rate_id: null, vat_rate: null }, 'PATCH')
    const { rows: [part] } = await sql<{ id: string }>`
      with invoice as (insert into sales.invoices (organization_id, company_id, order_id, issued_at, due_at, currency_code) values ('main', ${id}, ${sold.id}, '2026-10-01', '2026-10-31', 'EUR') returning id),
        line as (insert into sales.invoice_lines (organization_id, invoice_id, position, description, quantity, unit_price) select 'main', id, 1, 'Half of it', 1, 50 from invoice)
      select id::text from invoice`.execute(app.database.db)
    expect(await linesOf('invoice', part!.id)).toEqual([[1, null, 'Half of it', 1, '50.00']])
    expect(await read(`invoices/${part!.id}`)).toMatchObject({ vat: '0.00', total: '50.00' })
    const whole = await create('invoices', { company_id: id, order_id: sold.id, issued_at: '2026-10-01', due_at: '2026-10-31', currency_code: 'EUR' })
    expect(await read(`invoices/${whole.id}`)).toMatchObject({ vat: '0.00', total: '100.00' })
  })

  it('keeps the percentage agreed when the tax rate has changed since', async () => {
    const rate = await create('tax_rates', { name: 'Low', rate: '9' })
    const { id } = await company('Gale')
    const offer = await quote(id, { tax_rate_id: rate.id })
    await create('quote_lines', { quote_id: offer.id, position: 1, description: 'Work', quantity: 1, unit_price: '100' })
    const before = await order(id, { quote_id: offer.id })
    expect(before).toMatchObject({ tax_rate_id: rate.id, vat_rate: '9.00' })
    expect((await books(`tax_rates/${rate.id}`, { rate: '12' }, 'PATCH')).status).toBe(200)
    const sold = await order(id, { quote_id: offer.id })
    expect(await read(`orders/${sold.id}`)).toMatchObject({ tax_rate_id: null, vat_rate: '9.00', total: '109.00' })
    const bill = await create('invoices', { company_id: id, order_id: before.id, issued_at: '2026-10-01', due_at: '2026-10-31', currency_code: 'EUR' })
    expect(await read(`invoices/${bill.id}`)).toMatchObject({ tax_rate_id: null, vat_rate: '9.00', total: '109.00' })
  })

  it('takes no prices into another currency, but does take lines given with it', async () => {
    const { id } = await company('Hale')
    const offer = await quote(id)
    await create('quote_lines', { quote_id: offer.id, position: 1, description: 'Work', quantity: 1, unit_price: '100' })
    const sold = await order(id, { quote_id: offer.id })
    const dollars = { company_id: id, currency_code: 'USD' }
    const dates = { issued_at: '2026-10-01', due_at: '2026-10-31' }
    expect((await books('orders', { ...dollars, quote_id: offer.id })).status).toBe(400)
    expect((await books('invoices', { ...dollars, ...dates, order_id: sold.id })).status).toBe(400)
    expect((await read(`orders?filter=quote_id=${offer.id}`)).items).toHaveLength(1)

    const batch = await books(':batchWrite', { ops: [
      { op: 'create', resource: 'orders', ref: 'sold', data: { ...dollars, quote_id: offer.id } },
      { op: 'create', resource: 'order_lines', data: { order_id: { $ref: 'sold' }, position: 1, description: 'Half of it', quantity: 1, unit_price: '55' } },
    ] })
    expect(batch.status, JSON.stringify(batch.body)).toBe(200)
    expect(await linesOf('order', batch.body.results[0].record.id)).toEqual([[1, null, 'Half of it', 1, '55.00']])
  })

  it('takes lines only for a caller who may read every quote or order they could come from', async () => {
    const { id } = await company('Iris')
    const [draft, sent] = [await quote(id), await quote(id, { status: 'sent' })]
    const secret = await order(id)
    const clerk = await app.as('kim')
    expect((await clerk(`quotes/${draft.id}`)).status).toBe(404)
    for (const { id: quoteId } of [draft, sent]) expect(await clerk('orders', { company_id: id, currency_code: 'EUR', quote_id: quoteId })).toMatchObject({ status: 400, body: { errors: [{ field: 'quote_id' }] } })
    expect(await clerk('invoices', { company_id: id, currency_code: 'EUR', order_id: secret.id, issued_at: '2026-10-01', due_at: '2026-10-31' })).toMatchObject({ status: 400, body: { errors: [{ field: 'order_id' }] } })
    const own = await creator(clerk)('orders', { company_id: id, currency_code: 'EUR', status: 'confirmed' })
    expect((await clerk(`orders/${own.id}`, { quote_id: draft.id }, 'PATCH')).status).toBe(400)
  })

  it("shows a customer the quotes and orders of their companies and the lines on them, no drafts and nobody else's", async () => {
    const [mine, theirs] = [await company('Dune'), await company('Echo')]
    await create('people', { company_id: mine.id, first_name: 'Ann', last_name: 'Dune', user_id: 'ann' })
    const ann = await app.as('ann')
    for (const [kind, make, status] of [['quote', quote, 'sent'], ['order', order, 'confirmed']] as const) {
      const [shown, draft, other] = [await make(mine.id, { status }), await make(mine.id), await make(theirs.id, { status })]
      for (const { id } of [shown, draft, other]) await create(`${kind}_lines`, { [`${kind}_id`]: id, position: 1, description: 'Work', quantity: 1, unit_price: '10' })
      expect((await ann(`${kind}s`)).body.items.map((item: { id: string }) => item.id)).toEqual([shown.id])
      expect((await ann(`${kind}_lines`)).body.items.map((item: Record<string, string>) => item[`${kind}_id`])).toEqual([shown.id])
      for (const { id } of [draft, other]) expect((await ann(`${kind}s/${id}`)).status).toBe(404)
      expect((await ann(`${kind}s/${shown.id}`, { notes: 'Mine' }, 'PATCH')).status).toBe(403)
    }
  })

  it("refuses a reference to another organization's record", async () => {
    const { rows: [theirs] } = await sql<Record<'company' | 'person' | 'quote' | 'order', string>>`
      with company as (insert into crm.companies (organization_id, name, country_code, city) values ('other', 'Theirs', 'NL', 'Utrecht') returning id),
        person as (insert into crm.people (organization_id, company_id, first_name, last_name) select 'other', id, 'Eve', 'Other' from company returning id),
        quote as (insert into sales.quotes (organization_id, company_id, issued_at, valid_until, currency_code) select 'other', id, '2026-10-01', '2026-10-31', 'EUR' from company returning id),
        sold as (insert into sales.orders (organization_id, company_id, currency_code) select 'other', id, 'EUR' from company returning id)
      select company.id as company, person.id as person, quote.id as quote, sold.id as "order" from company, person, quote, sold`.execute(app.database.db)
    const { id } = await company('Fern')
    for (const values of [{ company_id: theirs!.company }, { person_id: theirs!.person }, { quote_id: theirs!.quote }]) {
      expect((await books('orders', { company_id: id, currency_code: 'EUR', ...values })).status, JSON.stringify(values)).toBe(409)
    }
    expect((await books('invoices', { company_id: id, order_id: theirs!.order, issued_at: '2026-10-01', due_at: '2026-10-31', currency_code: 'EUR' })).status).toBe(409)
    expect((await books('order_lines', { order_id: theirs!.order, position: 1, description: 'Work', quantity: 1, unit_price: '10' })).status).toBe(403)
  })
})

describe.skipIf(!ready)('quotes, orders and invoices in one currency, without products', () => {
  it('writes the currency itself, also on what it makes from them, and refuses another', async () => {
    const selection = "currency: 'EUR', quotes: true, orders: true, invoices: true, quote_products: false, order_products: false, invoice_products: false, quote_pdf: false, invoice_pdf: false"
    const app = await serve(`contacts(), financials({ ${selection} })`, { admin: roles.admin, bookkeeper: roles.bookkeeper, clerk: ['orders.read', 'orders.create', 'order_lines.read'] })
    try {
      const books = await app.as('books')
      const create = creator(books)
      const { id } = await create('companies', { name: 'Acme', country_code: 'NL', city: 'Utrecht' })
      const offer = await create('quotes', { company_id: id, status: 'accepted', issued_at: '2026-10-01', valid_until: '2026-10-31' })
      await create('quote_lines', { quote_id: offer.id, position: 1, description: 'Work', quantity: 1, unit_price: '10' })
      const sold = (await books(`quotes/${offer.id}:create`, { action: 'create_order', inputs: {} })).body
      expect(sold).toMatchObject({ quote_id: offer.id, currency_code: 'EUR' })
      expect((await (await app.as('kim'))('orders', { company_id: id, quote_id: offer.id })).status).toBe(400)
      await books(`orders/${sold.id}`, { status: 'confirmed' }, 'PATCH')
      const bill = await books(`orders/${sold.id}:create`, { action: 'create_invoice', inputs: { issued_at: '2026-11-01', due_at: '2026-12-01' } })
      expect(bill.status, JSON.stringify(bill.body)).toBe(201)
      expect((await books(`invoices/${bill.body.id}`)).body).toMatchObject({ order_id: sold.id, currency_code: 'EUR', total: '10.00' })
      expect((await books('orders', { company_id: id, currency_code: 'USD' })).status).toBe(400)
      expect((await books('products')).status).toBe(404)
    } finally {
      await app.stop()
    }
  }, setupTimeoutMs)
})
