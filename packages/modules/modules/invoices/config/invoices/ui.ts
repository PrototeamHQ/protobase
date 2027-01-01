import { l, view } from '@protobase/schema'
import { amountIn, type InvoiceMoney } from '../money'
import type { invoicesIn } from './data'

export const invoicesViewIn = ({ currency }: InvoiceMoney) => view<ReturnType<typeof invoicesIn>>('invoices')
  .title((r) => r.number)
  .names({ singular: 'Invoice', plural: 'Invoices' })
  .icon('file-text')
  .nav({ recent: { status: 'status', tones: { draft: 'neutral', sent: 'info', overdue: 'danger' }, filter: 'status != "paid"', orderBy: 'issued_at desc', limit: 3 } })
  .fields((r) => ({
    number: r.number.help('Assigned when the invoice is created, unless you give one.').format('code'),
    company_id: r.company_id.label('Customer').help('The company that receives the invoice.'),
    status: r.status.help('Sent invoices are emailed to the customer; overdue ones trigger reminders.').format('badge')
      .valueLabels({ draft: 'Draft', sent: 'Sent', paid: 'Paid', overdue: 'Overdue' })
      .valueColors({ sent: 'blue', paid: 'green', overdue: 'red' }),
    issued_at: r.issued_at.label('Issue date').help('The date printed on the invoice.'),
    due_at: r.due_at.label('Due date').help('Usually the issue date plus the payment terms.'),
    currency_code: r.currency_code.label('Currency'),
    tax_rate_id: r.tax_rate_id.label('Tax rate').help('Fills in the VAT rate. Left empty on a new invoice, the default rate is used.'),
    vat_rate: r.vat_rate.label('VAT rate').help('Percentage added to the subtotal. Left empty without a tax rate, the invoice charges no VAT.').format('percent'),
    subtotal: amountIn({ currency })(r.subtotal),
    vat: amountIn({ currency })(r.vat.label('VAT')),
    total: amountIn({ currency })(r.total.help('Subtotal plus VAT.')),
  }))
  .list((r) => ({
    columns: [r.number, r.company_id, r.status, r.issued_at, r.due_at, r.total, ...(currency === undefined ? [r.currency_code] : [])],
    search: [r.number],
  }))
  .filters((r, w) => [w.facets(r.status), w.dateRange(r.issued_at, { presets: ['30d', '90d', 'quarter', 'year'] })])
  .layout((r) => [
    l.section('Billing details', [r.company_id, r.status, r.issued_at, r.due_at, ...(currency === undefined ? [r.currency_code] : [])], {
      help: 'Who is being billed and when payment is due. Changes are saved when you press Save.',
    }),
    l.section('Totals', [r.tax_rate_id, r.vat_rate, r.subtotal, r.vat, r.total], {
      help: 'Calculated from the invoice lines. The VAT rate applies to the whole invoice.',
    }),
    l.related('Lines', {
      resource: 'invoice_lines',
      field: 'invoice_id',
      lines: true,
      help: 'What the invoice bills for. Edit a line in place, add one, or drag the handle to change the order; Save applies it all.',
    }),
    l.sidebar([r.status, r.total]),
  ])
  .saveFeedback('button')
  .actions((a) => [
    a.link('send', { label: 'Send to customer', icon: 'send', href: 'mailto:{{company_email}}?subject=Invoice%20{{number}}' }),
    a.update('mark_sent', { label: 'Mark as sent', icon: 'send', set: { status: 'sent' }, when: "status = 'draft'" }),
    a.update('recordPayment', { label: 'Record payment', icon: 'wallet', set: { status: 'paid' } }),
  ])
