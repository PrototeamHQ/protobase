import { extendResource, f, l } from '@protobase/schema'

/** What this ERP keeps of an order beside the orders module: who sells it, the discount agreed and whether it is paid. */
export const orderSales = extendResource('orders', {
  fields: {
    owner_id: f.relation('users').optional().filterable().sortable(),
    discount_percent: f.decimal({ precision: 5, scale: 2 }).default('0'),
    paid: f.boolean().default(false).filterable().sortable(),
  },
  fieldViews: (field) => [
    field('owner_id').label('Owner').help('The colleague who sells it. Sales people see the orders they own.'),
    field('discount_percent').label('Discount').help('The discount agreed, already in the prices of the lines.').format('percent'),
    field('paid').help('Set when the payment has been received.'),
  ],
  columns: (field) => [field('discount_percent'), field('paid'), field('owner_id')],
  columnsBefore: 'created_at',
  actions: (a) => [a.update('markPaid', { label: 'Mark as paid', icon: 'wallet', set: { paid: true }, confirm: 'Record that the customer paid this order?' })],
  layout: (field) => [l.section('Sales', [field('owner_id'), field('discount_percent'), field('paid')])],
})
