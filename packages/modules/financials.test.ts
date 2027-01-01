import { describe, expect, it } from 'vitest'
import { financials, invoices } from './index'

const ids = (...args: Parameters<typeof financials>) => financials(...args).map(({ manifest }) => manifest.id)

describe('financials', () => {
  it('always brings currencies, taxes and numbering, and with invoices their links', () => {
    expect(ids()).toEqual(['currencies', 'taxes', 'numbering'])
    expect(ids({ invoices: true })).toEqual(['currencies', 'taxes', 'numbering', 'invoices', 'invoice_products', 'invoice_pdf'])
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
