import { describe, expect, it } from 'vitest'
import { f } from '../fields'
import { resource } from '../resource'
import { checkFilter } from './check'
import { invoiceModel } from './fixtures'
import { parseFilter } from './parse'
import { printFilter } from './print'

// A lookup's filter on invoices, read for each payment: `{{name}}` is the payment's field
const payments = resource('payments')
  .table('payments')
  .fields({ id: f.integer(), invoice_id: f.relation('invoice'), currency: f.currency(), amount: f.decimal({ precision: 12, scale: 2 }) })
  .primaryKey((r) => r.id)
  .toModel()

const parsed = (source: string) => parseFilter(source, { rowFields: true })
const checked = (source: string) => checkFilter(invoiceModel, parsed(source).ast!, { row: payments })

describe('{{name}} in a lookup filter', () => {
  it("is the record's field, where the template stands in the text", () => {
    const { ast, ok } = parsed('status = "paid" AND currency = {{currency}}')
    expect(ok).toBe(true)
    expect(ast).toMatchObject({ kind: 'and', args: [{ kind: 'compare' }, { kind: 'compare', field: { path: ['currency'] }, value: { kind: 'row', field: 'currency', span: { start: 31, end: 43 } } }] })
    expect(printFilter(ast!)).toBe('status = "paid" AND currency = {{currency}}')
  })

  it('stays text when it is written quoted, and in any other filter', () => {
    expect(parsed('title = "{currency}"').ast).toMatchObject({ value: { kind: 'string', value: '{currency}' } })
    expect(parseFilter('currency = {{currency}}').ast).toMatchObject({ value: { kind: 'string', value: '{{currency}}' } })
  })

  it('stands only for a value compared with a field', () => {
    expect(parsed('in(currency, {{currency}})').errors[0]).toMatchObject({ code: 'unsupported', message: '{{currency}} can only be compared with a field' })
    expect(parsed('{{currency}}').errors[0]).toMatchObject({ code: 'unsupported' })
  })

  it('names a field of the record, of the same type as the field it is compared with', () => {
    expect(checked('currency = {{currency}} AND total > {{amount}}')).toMatchObject({ ok: true, filter: { args: [{ value: { kind: 'row', field: 'currency' } }, { op: '>' }] } })
    expect(checked('currency = {{missing}}')).toMatchObject({ ok: false, errors: [{ code: 'invalid-value', message: 'Unknown field "missing" of payments in {{missing}}' }] })
    expect(checked('total = {{currency}}')).toMatchObject({ ok: false, errors: [{ message: 'Field "total" is decimal, but {{currency}} is currency' }] })
    expect(checkFilter(invoiceModel, parsed('currency = {{currency}}').ast!)).toMatchObject({ ok: false, errors: [{ message: "{{currency}} only stands for a field in a lookup's filter" }] })
  })

  it('keeps to the operators of the field compared', () => {
    expect(checked('status > {{currency}}')).toMatchObject({ ok: false, errors: [{ code: 'operator-not-allowed' }] })
  })
})
