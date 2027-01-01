import type { AppModule } from '@protobase/config'
import { currencies } from './modules/currencies/module'
import { invoicePdf } from './modules/invoice_pdf/module'
import { invoiceProducts } from './modules/invoice_products/module'
import { invoices } from './modules/invoices/module'
import { numbering } from './modules/numbering/module'
import { orderInvoices } from './modules/order_invoices/module'
import { orderProducts } from './modules/order_products/module'
import { orders } from './modules/orders/module'
import { quoteOrders } from './modules/quote_orders/module'
import { quotePdf } from './modules/quote_pdf/module'
import { quoteProducts } from './modules/quote_products/module'
import { quotes } from './modules/quotes/module'
import { taxes } from './modules/taxes/module'

/** One member of a group: on or off, its own options, or a copy of it you configured yourself. */
type Member<Make extends (options: never) => AppModule> = boolean | NonNullable<Parameters<Make>[0]> | AppModule

const member = <Options extends object>(choice: boolean | Options | AppModule, make: (options?: Options) => AppModule, defaults?: Options): AppModule[] => {
  if (choice === false) return []
  if (choice === true) return [make(defaults)]
  return ['manifest' in choice ? choice as AppModule : make({ ...defaults, ...choice as Options })]
}

/** The members of `financials()`, each named by its module. */
export type FinancialsOptions = {
  /** The ISO code of the currency every quote, order and invoice is in, such as EUR. Left out, each names its own. */
  currency?: string
  /** The currencies prices, quotes, orders and invoices are in. */
  currencies?: Member<typeof currencies>
  /** The tax rates quotes, orders and invoices take. */
  taxes?: Member<typeof taxes>
  /** The number series of quotes, orders and invoices. */
  numbering?: Member<typeof numbering>
  /** Quotes. Needs contacts. */
  quotes?: Member<typeof quotes>
  /** Orders. Needs contacts. */
  orders?: Member<typeof orders>
  /** Invoices. Needs contacts. */
  invoices?: Member<typeof invoices>
  /** The product of a quote line, on with quotes. Needs products. */
  quote_products?: Member<typeof quoteProducts>
  /** The product of an order line, on with orders. Needs products. */
  order_products?: Member<typeof orderProducts>
  /** The product of an invoice line, on with invoices. Needs products. */
  invoice_products?: Member<typeof invoiceProducts>
  /** The order an accepted quote becomes, on with quotes and orders. */
  quote_orders?: Member<typeof quoteOrders>
  /** The invoice that bills an order, on with orders and invoices. */
  order_invoices?: Member<typeof orderInvoices>
  /** The PDF of an invoice, on with invoices. Needs @protobase/documents. */
  invoice_pdf?: Member<typeof invoicePdf>
  /** The PDF of a quote, on with quotes. Needs @protobase/documents. */
  quote_pdf?: Member<typeof quotePdf>
}

/** The currency a selected module puts its records in, which a link that makes such a record must know. */
const currencyOf = ([module]: AppModule[]) => {
  const { currency } = (module?.options ?? {}) as { currency?: string }
  return currency === undefined ? {} : { currency }
}

/**
 * The money side of an app as its single modules and the links between them: currencies, taxes and numbering, and
 * quotes, orders and invoices when you turn them on. Each module also works by itself.
 */
export const financials = ({ currency, ...choices }: FinancialsOptions = {}) => {
  const money = currency === undefined ? {} : { currency }
  const quoting = member(choices.quotes ?? false, quotes, money)
  const ordering = member(choices.orders ?? false, orders, money)
  const billing = member(choices.invoices ?? false, invoices, money)
  const [quoted, ordered, billed] = [quoting.length > 0, ordering.length > 0, billing.length > 0]
  return [
    ...member(choices.currencies ?? true, currencies),
    ...member(choices.taxes ?? true, taxes),
    ...member(choices.numbering ?? true, numbering),
    ...quoting,
    ...ordering,
    ...billing,
    ...member(choices.quote_products ?? quoted, quoteProducts),
    ...member(choices.order_products ?? ordered, orderProducts),
    ...member(choices.invoice_products ?? billed, invoiceProducts),
    ...member(choices.quote_orders ?? (quoted && ordered), quoteOrders, currencyOf(ordering)),
    ...member(choices.order_invoices ?? (ordered && billed), orderInvoices, currencyOf(billing)),
    ...member(choices.invoice_pdf ?? billed, invoicePdf),
    ...member(choices.quote_pdf ?? quoted, quotePdf),
  ]
}
