import type { AppModule } from '@protobase/config'
import { currencies } from './modules/currencies/module'
import { invoicePdf } from './modules/invoice_pdf/module'
import { invoiceProducts } from './modules/invoice_products/module'
import { invoices } from './modules/invoices/module'
import { numbering } from './modules/numbering/module'
import { taxes } from './modules/taxes/module'

/** One member of a group: on or off, its own options, or a copy of it you configured yourself. */
type Member<Make extends (options: never) => AppModule> = boolean | NonNullable<Parameters<Make>[0]> | AppModule

const member = <Options extends object>(choice: boolean | Options | AppModule, make: (options?: Options) => AppModule): AppModule[] => {
  if (choice === false) return []
  if (choice === true) return [make()]
  return ['manifest' in choice ? choice as AppModule : make(choice as Options)]
}

/** The members of `financials()`, each named by its module. */
export type FinancialsOptions = {
  /** The currencies prices and invoices are in. */
  currencies?: Member<typeof currencies>
  /** The tax rates invoices take. */
  taxes?: Member<typeof taxes>
  /** The number series of invoices. */
  numbering?: Member<typeof numbering>
  /** Invoices, with the options of `invoices()` such as `{ currency: 'EUR' }`. Needs contacts. */
  invoices?: Member<typeof invoices>
  /** The product of an invoice line, on with invoices. Needs products. */
  invoice_products?: Member<typeof invoiceProducts>
  /** The PDF of an invoice, on with invoices. Needs @protobase/documents. */
  invoice_pdf?: Member<typeof invoicePdf>
}

/**
 * The money side of an app as its single modules and the links between them: currencies, taxes and numbering, and
 * invoices when you turn them on. Each module also works by itself.
 */
export const financials = ({ invoices: billing = false, invoice_products = billing !== false, invoice_pdf = billing !== false, ...base }: FinancialsOptions = {}) => [
  ...member(base.currencies ?? true, currencies),
  ...member(base.taxes ?? true, taxes),
  ...member(base.numbering ?? true, numbering),
  ...member(billing, invoices),
  ...member(invoice_products, invoiceProducts),
  ...member(invoice_pdf, invoicePdf),
]
