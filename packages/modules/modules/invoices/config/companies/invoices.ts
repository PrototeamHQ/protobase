import { extendResource, l } from '@protobase/schema'
import type { InvoiceMoney } from '../money'

/** A company's invoices, on its own page, with the currency of each when the app fixes none. */
export const companyInvoicesIn = ({ currency }: InvoiceMoney) => extendResource('companies', {
  layout: () => [l.related('Invoices', { resource: 'invoices', field: 'company_id', columns: ['number', 'status', 'issued_at', 'due_at', 'total', ...(currency === undefined ? ['currency_code'] : [])] })],
})
