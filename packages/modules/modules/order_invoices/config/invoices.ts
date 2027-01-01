import { extendResource, f, l } from '@protobase/schema'

/** The order an invoice bills, which "Create invoice" on an order fills in. */
export const invoiceOrder = extendResource('invoices', {
  fields: { order_id: f.relation('orders').optional().filterable().sortable() },
  fieldViews: (field) => [field('order_id').label('Order').help('The order this invoice bills, if any. A new invoice without lines takes the lines of the order.')],
  layout: (field) => [l.section('From order', [field('order_id')])],
})
