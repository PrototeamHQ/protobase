import { describe, expect, it } from 'vitest'
import { financials, invoices } from './index'

const ids = (...args: Parameters<typeof financials>) => financials(...args).map(({ manifest }) => manifest.id)

describe('financials', () => {
  it('always brings currencies, taxes and numbering, and with invoices their links', () => {
    expect(ids()).toEqual(['currencies', 'taxes', 'numbering'])
    expect(ids({ invoices: true })).toEqual(['currencies', 'taxes', 'numbering', 'invoices', 'invoice_products', 'invoice_pdf'])
  })

  it('adds what links quotes, orders and invoices once both sides are on', () => {
    expect(ids({ quotes: true, orders: true, quote_pdf: false })).toEqual(['currencies', 'taxes', 'numbering', 'quotes', 'orders', 'quote_products', 'order_products', 'quote_orders'])
    expect(ids({ orders: true, invoices: true, order_products: false, invoice_products: false, invoice_pdf: false })).toEqual(['currencies', 'taxes', 'numbering', 'orders', 'invoices', 'order_invoices'])
    expect(ids({ quotes: true, orders: true, quote_orders: false })).not.toContain('quote_orders')
  })

  it('draws the PDF of quotes as of invoices, each on with what it draws', () => {
    expect(ids({ quotes: true })).toEqual(['currencies', 'taxes', 'numbering', 'quotes', 'quote_products', 'quote_pdf'])
    expect(ids({ quotes: true, invoices: true, quote_pdf: false })).not.toContain('quote_pdf')
    expect(ids({ orders: true })).not.toContain('quote_pdf')
  })

  it('puts every member in the one currency, and tells a link the currency of what it makes', () => {
    const currencyOf = (...args: Parameters<typeof financials>) => Object.fromEntries(financials(...args).map(({ manifest, options }) => [manifest.id, (options as { currency?: string }).currency]))
    expect(currencyOf({ currency: 'EUR', quotes: true, orders: true, invoices: true })).toMatchObject({ quotes: 'EUR', orders: 'EUR', invoices: 'EUR', quote_orders: 'EUR', order_invoices: 'EUR' })
    expect(currencyOf({ orders: true, invoices: { currency: 'USD' } })).toMatchObject({ orders: undefined, invoices: 'USD', order_invoices: 'USD' })
  })

  it('leaves out what is switched off', () => {
    expect(ids({ invoices: true, taxes: false, invoice_products: false, invoice_pdf: false })).toEqual(['currencies', 'numbering', 'invoices'])
  })

  it("passes a member its options, or takes the app's own copy of it", () => {
    const billing = (choice: NonNullable<Parameters<typeof financials>[0]>['invoices']) => financials({ invoices: choice }).find(({ manifest }) => manifest.id === 'invoices')
    expect(billing({ currency: 'EUR' })?.options).toEqual({ currency: 'EUR' })
    const own = invoices({ currency: 'USD' })
    expect(billing(own)).toBe(own)
  })
})
