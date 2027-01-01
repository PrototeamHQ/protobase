import { extendResource } from '@protobase/schema'

export { invoicePdf } from './pdf'

/** The button that opens the invoice's PDF. */
export const openInvoicePdf = extendResource('invoices', {
  actions: (a) => [a.open('pdf', { label: 'Open PDF', icon: 'file-text', document: 'pdf' })],
})
