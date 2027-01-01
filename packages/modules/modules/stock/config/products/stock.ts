import { extendResource, l } from '@protobase/schema'

/** Where a product lies and how it got there, on its own page. */
export const productStock = extendResource('products', {
  layout: () => [
    l.related('Stock', { resource: 'stock_levels', field: 'product_id', columns: ['warehouse_id', 'location_id', 'quantity'] }),
    l.related('Stock moves', { resource: 'stock_moves', field: 'product_id', sort: 'moved_at desc', columns: ['moved_at', 'kind', 'quantity', 'location_id', 'reference'] }),
  ],
})
