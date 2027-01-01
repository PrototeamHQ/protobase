import { beforeAll, describe, expect, it } from 'vitest'
import { pdfText } from '../../test-support/pdf-text'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import { ofMyCompanies, roles, serve, setupTimeoutMs } from './business-modules-support'

const ready = await postgresTemplateReady('empty')

const optionRoles = {
  ...roles,
  bookkeeper: [...roles.bookkeeper, 'quote_options.*'],
  customer: [{ 'quotes.read': { filter: `status != "draft" AND ${ofMyCompanies('company_id')}` } }, 'quote_lines.read', 'quote_options.read', 'companies.read'],
}

type Caller = Awaited<ReturnType<Awaited<ReturnType<typeof serve>>['as']>>

describe.skipIf(!ready)('a quote with options, on Postgres', () => {
  let app: Awaited<ReturnType<typeof serve>>
  let books: Caller
  beforeAll(async () => {
    app = await serve('contacts(), products(), financials({ quotes: true, orders: true })', optionRoles)
    books = await app.as('books')
    return () => app.stop()
  }, setupTimeoutMs)

  const create = async (resource: string, body: object) => {
    const made = await books(resource, body)
    expect(made.status, JSON.stringify(made.body)).toBe(201)
    return made.body
  }
  const read = async (path: string) => (await books(path)).body
  const change = (path: string, values: object) => books(path, values, 'PATCH')
  const quoteFor = (companyId: string, values: object = {}) =>
    create('quotes', { company_id: companyId, issued_at: '2026-10-01', valid_until: '2026-10-31', currency_code: 'EUR', vat_rate: '21', ...values })
  const line = (quoteId: string, position: number, description: string, price: string, optionId?: string) =>
    create('quote_lines', { quote_id: quoteId, position, description, quantity: 1, unit_price: price, ...(optionId && { option_id: optionId }) })
  const totals = async (quoteId: string) => (await read(`quote_options?filter=quote_id=${quoteId}&order_by=position`)).items.map(({ name, total }: Record<string, string>) => [name, total])
  const order = (quoteId: string) => books(`quotes/${quoteId}:create`, { action: 'create_order', inputs: {} })

  // A call-out in every option, and a boiler of its own in each
  const offer = async () => {
    const { id: companyId } = await create('companies', { name: 'Acme', country_code: 'NL', city: 'Utrecht' })
    const { id } = await quoteFor(companyId, { status: 'sent' })
    await line(id, 1, 'Call-out', '100')
    const [good, better, best] = [await create('quote_options', { quote_id: id, name: 'Good' }), await create('quote_options', { quote_id: id, name: 'Better', recommended: true }), await create('quote_options', { quote_id: id, name: 'Best' })]
    await line(id, 2, 'Plain boiler', '900', good.id)
    await line(id, 3, 'Quiet boiler', '1400', better.id)
    await line(id, 4, 'Smart boiler', '1900', best.id)
    return { id, companyId, good, better, best }
  }

  it('totals each option with the lines in every option, and the quote as the chosen, recommended or first one', async () => {
    const { id, good, better } = await offer()
    expect(await totals(id)).toEqual([['Good', '1210.00'], ['Better', '1815.00'], ['Best', '2420.00']])
    expect(await read(`quotes/${id}`)).toMatchObject({ option_count: 3, subtotal: '1500.00', total: '1815.00' })
    await change(`quote_options/${better.id}`, { recommended: false })
    expect(await read(`quotes/${id}`)).toMatchObject({ total: '1210.00' })
    expect((await change(`quotes/${id}`, { vat_rate: '10' })).body).toMatchObject({ total: '1100.00' })
    expect(await totals(id)).toEqual([['Good', '1100.00'], ['Better', '1650.00'], ['Best', '2200.00']])
    expect((await change(`quotes/${id}`, { chosen_option_id: better.id })).body).toMatchObject({ subtotal: '1500.00', vat: '150.00', total: '1650.00' })
    await change(`quote_options/${good.id}`, { recommended: true })
    expect(await read(`quotes/${id}`)).toMatchObject({ total: '1650.00' })
  })

  it('accepts the quote only for a chosen option, and makes the order of that one', async () => {
    const { id, best } = await offer()
    expect(await change(`quotes/${id}`, { status: 'accepted' })).toMatchObject({ status: 400, body: { errors: [{ field: 'chosen_option_id', message: 'Pick the option the customer chose before you mark the quote as accepted.' }] } })
    await change(`quotes/${id}`, { chosen_option_id: best.id })
    expect((await change(`quotes/${id}`, { status: 'accepted' })).status).toBe(200)
    const made = await order(id)
    expect(made.status, JSON.stringify(made.body)).toBe(201)
    expect(await read(`orders/${made.body.id}`)).toMatchObject({ quote_id: id, total: '2420.00' })
    expect((await read(`order_lines?filter=order_id=${made.body.id}&order_by=position`)).items.map((item: Record<string, string>) => item.description)).toEqual(['Call-out', 'Smart boiler'])
  })

  it('makes no order while none is chosen, unless the order brings lines of its own', async () => {
    const { id, companyId } = await offer()
    const values = { company_id: companyId, quote_id: id, currency_code: 'EUR' }
    expect((await books('orders', values)).status).toBe(400)
    expect((await books(':batchWrite', { ops: [
      { op: 'create', resource: 'orders', ref: 'sold', data: values },
      { op: 'create', resource: 'order_lines', data: { order_id: { $ref: 'sold' }, position: 1, description: 'Repair', quantity: 1, unit_price: '55' } },
    ] })).status).toBe(200)
  })

  it('takes the option of no other quote, and one recommended option', async () => {
    const [mine, other] = [await offer(), await offer()]
    expect((await change(`quotes/${mine.id}`, { chosen_option_id: other.good.id })).status).toBe(409)
    expect((await books('quote_lines', { quote_id: mine.id, option_id: other.good.id, position: 9, description: 'Work', quantity: 1, unit_price: '1' })).status).toBe(409)
    expect((await change(`quote_options/${mine.good.id}`, { recommended: true })).status).toBe(409)
  })

  it('forgets the choice of an option that is deleted', async () => {
    const { id, companyId } = await offer()
    const extra = await create('quote_options', { quote_id: id, name: 'Extra' })
    expect(extra.position).toBe(4)
    await change(`quotes/${id}`, { chosen_option_id: extra.id })
    expect((await books(`quote_options/${extra.id}`, undefined, 'DELETE')).status).toBe(204)
    expect(await read(`quotes/${id}`)).toMatchObject({ company_id: companyId, chosen_option_id: null, option_count: 3, total: '1815.00' })
  })

  it('works without options as before: every line counts, and the order takes them all', async () => {
    const { id: companyId } = await create('companies', { name: 'Bolt', country_code: 'NL', city: 'Utrecht' })
    const { id } = await quoteFor(companyId, { status: 'sent' })
    await line(id, 1, 'Boiler', '900')
    await line(id, 2, 'Fitting', '100')
    expect((await change(`quotes/${id}`, { status: 'accepted' })).body).toMatchObject({ option_count: 0, total: '1210.00' })
    expect(await read(`orders/${(await order(id)).body.id}`)).toMatchObject({ total: '1210.00' })
    const pdf = pdfText((await books(`quotes/${id}/pdf`)).bytes)
    expect(pdf).toContain('Boiler')
    expect(pdf).not.toMatch(/option/i)
  })

  it("draws the options in the quote's PDF for the customer, and shows nobody else's", async () => {
    const { id, companyId, best } = await offer()
    await create('people', { company_id: companyId, first_name: 'Ann', last_name: 'Acme', user_id: 'ann' })
    const ann = await app.as('ann')
    const text = async () => pdfText((await ann(`quotes/${id}/pdf`)).bytes)
    const before = await text()
    for (const part of ['In every option', 'Call-out', 'Good', 'Plain boiler', 'Better', 'Recommended', 'Best', 'Smart boiler', '2420.00']) expect(before).toContain(part)
    expect(before).not.toContain('Your choice')
    await change(`quotes/${id}`, { chosen_option_id: best.id })
    expect(await text()).toContain('Your choice')
    const hidden = await offer()
    expect((await ann(`quotes/${hidden.id}/pdf`)).status).toBe(404)
    expect((await ann(`quote_options/${hidden.good.id}`)).status).toBe(404)
  })
})
