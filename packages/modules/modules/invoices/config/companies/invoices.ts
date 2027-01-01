import { extendResource, l } from '@protobase/schema'

/** A company's invoices, on its own page. */
export const companyInvoices = extendResource('companies', {
  layout: () => [l.related('Invoices', { resource: 'invoices', field: 'company_id', columns: ['number', 'status', 'issued_at', 'due_at', 'total'] })],
})
