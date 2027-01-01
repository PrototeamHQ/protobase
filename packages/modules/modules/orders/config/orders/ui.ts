import { l, view } from '@protobase/schema'
import { amountIn, type OrderMoney } from '../money'
import type { ordersIn } from './data'

export const ordersViewIn = ({ currency }: OrderMoney) => view<ReturnType<typeof ordersIn>>('orders')
  .title((r) => r.number)
  .names({ singular: 'Order', plural: 'Orders' })
  .icon('shopping-cart')
  .nav({
    recent: {
      status: 'status',
      tones: { draft: 'neutral', confirmed: 'info', picking: 'warning', shipped: 'success' },
      pulse: ['picking'],
      filter: 'status != "delivered" AND status != "cancelled"',
      orderBy: 'created_at desc',
    },
  })
  .fields((r) => ({
    number: r.number.help('Assigned when the order is created, unless you give one.').format('code'),
    company_id: r.company_id.label('Customer').help('The company that orders.'),
    person_id: r.person_id.label('Contact').help('Who at the customer the order is with.').choices({ filter: 'company_id = {{@form.company_id}}', orderBy: 'id' }),
    status: r.status.help('Where the order is in its life.').format('badge')
      .valueLabels({ draft: 'Draft', confirmed: 'Confirmed', picking: 'Picking', shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled' })
      .valueColors({ confirmed: 'blue', picking: 'amber', shipped: 'violet', delivered: 'green', cancelled: 'red' }),
    currency_code: r.currency_code.label('Currency'),
    tax_rate_id: r.tax_rate_id.label('Tax rate').help('Fills in the VAT rate. Left empty on a new order, the default rate is used.'),
    vat_rate: r.vat_rate.label('VAT rate').help('Percentage added to the subtotal. Left empty without a tax rate, the order charges no VAT.').format('percent'),
    subtotal: amountIn({ currency })(r.subtotal),
    vat: amountIn({ currency })(r.vat.label('VAT')),
    total: amountIn({ currency })(r.total.help('Subtotal plus VAT.')),
    notes: r.notes.multiline(),
    created_at: r.created_at.label('Created').format('absolute'),
  }))
  .list((r) => ({
    columns: [r.number, r.company_id, r.status, r.total, ...(currency === undefined ? [r.currency_code] : []), r.created_at],
    sort: [[r.created_at, 'desc']],
    search: [r.number],
  }))
  .filters((r, w) => [
    w.facets(r.status),
    w.dateRange(r.created_at, { presets: ['7d', '30d', '90d', 'quarter', 'year'] }),
    w.range(r.total, { histogram: true }),
  ])
  .chart((r) => ({ field: r.created_at, range: '30d', granularity: 'day' }))
  .layout((r) => [
    l.section('Order details', [r.company_id, r.person_id, r.status, ...(currency === undefined ? [r.currency_code] : []), r.notes], {
      help: 'Who orders, and how far the order is.',
    }),
    l.section('Totals', [r.tax_rate_id, r.vat_rate, r.subtotal, r.vat, r.total], {
      help: 'Calculated from the order lines. The VAT rate applies to the whole order.',
    }),
    l.related('Lines', {
      resource: 'order_lines',
      field: 'order_id',
      lines: true,
      help: 'What is ordered. Edit a line in place, add one, or drag the handle to change the order; Save applies it all.',
    }),
    l.sidebar([r.status, r.total]),
  ])
  .saveFeedback('button')
  .actions((a) => [
    a.update('confirm', { label: 'Confirm', set: { status: 'confirmed' }, when: "status = 'draft'" }),
  ])
