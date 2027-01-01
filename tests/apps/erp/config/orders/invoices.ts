import { extendResource, f, l } from '@protobase/schema'

/** The order an invoice of the invoices module bills, which "Create invoice" on an order fills in. */
export const invoiceOrder = extendResource('invoices', {
  fields: { order_id: f.relation('orders').optional().filterable().sortable() },
  fieldViews: (field) => [field('order_id').label('Order').help('The sales order this invoice bills, if any.')],
  layout: (field) => [l.section('Sales order', [field('order_id')])],
})
