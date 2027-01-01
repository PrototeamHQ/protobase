import { extendResource, f } from '@protobase/schema'

/** The product a quote line sells, if any. */
export const quoteLineProduct = extendResource('quote_lines', {
  fields: { product_id: f.relation('products').optional().filterable().sortable() },
  fieldViews: (field) => [field('product_id').label('Product').scan({ by: 'sku' })],
  columns: (field) => [field('product_id')],
  columnsBefore: 'description',
})
