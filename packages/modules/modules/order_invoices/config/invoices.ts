import { extendResource, f, l, type AccessContext } from '@protobase/schema'

// An invoice takes the lines and prices of the order it names, so naming one needs the right to read every order and its lines.
const readsEvery = (ctx: AccessContext) => ['orders.read', 'order_lines.read'].every((right) => ctx.holds?.(right) ?? false)

/** The order an invoice bills, which "Create invoice" on an order fills in. */
export const invoiceOrder = extendResource('invoices', {
  fields: { order_id: f.relation('orders').optional().filterable().sortable().access({ create: readsEvery, update: readsEvery }) },
  fieldViews: (field) => [field('order_id').label('Order').help('The order this invoice bills, if any. A new invoice without lines takes the lines of the order.')],
  layout: (field) => [l.section('From order', [field('order_id')])],
})
