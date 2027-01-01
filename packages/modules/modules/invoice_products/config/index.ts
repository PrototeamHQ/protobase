import { extendResource, f } from '@protobase/schema'

/** The product an invoice line bills, if any. */
export const invoiceLineProduct = extendResource('invoice_lines', {
  fields: { product_id: f.relation('products').optional().filterable().sortable() },
  fieldViews: (field) => [field('product_id').label('Product').scan({ by: 'sku' })],
  columns: (field) => [field('product_id')],
  columnsBefore: 'description',
})
