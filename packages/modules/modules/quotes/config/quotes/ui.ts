import { l, view } from '@protobase/schema'
import { amountIn, type QuoteMoney } from '../money'
import type { quotesIn } from './data'

export const quotesViewIn = ({ currency }: QuoteMoney) => view<ReturnType<typeof quotesIn>>('quotes')
  .title((r) => r.number)
  .names({ singular: 'Quote', plural: 'Quotes' })
  .icon('file-text')
  .nav({ recent: { status: 'status', tones: { draft: 'neutral', sent: 'info' }, filter: 'status = "draft" OR status = "sent"', orderBy: 'issued_at desc', limit: 3 } })
  .fields((r) => ({
    number: r.number.help('Assigned when the quote is created, unless you give one.').format('code'),
    company_id: r.company_id.label('Customer').help('The company the quote is for.'),
    person_id: r.person_id.label('Contact').help('Who at the customer the quote is for.').choices({ filter: 'company_id = {{@form.company_id}}', orderBy: 'id' }),
    status: r.status.help('Whether the customer has the quote, and what they answered.').format('badge')
      .valueLabels({ draft: 'Draft', sent: 'Sent', accepted: 'Accepted', declined: 'Declined' })
      .valueColors({ sent: 'blue', accepted: 'green', declined: 'red' }),
    issued_at: r.issued_at.label('Issue date').help('The date printed on the quote.'),
    valid_until: r.valid_until.label('Valid until').help('The last day the customer can accept the quote.'),
    currency_code: r.currency_code.label('Currency'),
    tax_rate_id: r.tax_rate_id.label('Tax rate').help('Fills in the VAT rate. Left empty on a new quote, the default rate is used.'),
    vat_rate: r.vat_rate.label('VAT rate').help('Percentage added to the subtotal. Left empty without a tax rate, the quote charges no VAT.').format('percent'),
    subtotal: amountIn({ currency })(r.subtotal),
    vat: amountIn({ currency })(r.vat.label('VAT')),
    total: amountIn({ currency })(r.total.help('Subtotal plus VAT. With options, that of the chosen one, until then the recommended one, or else the first.')),
    chosen_option_id: r.chosen_option_id.label('Chosen option').help('The option the customer picked in their reply. An order takes its lines.').choices({ filter: 'quote_id = {{@form.id}}', orderBy: 'position', detail: ['total'] }),
    notes: r.notes.multiline(),
  }))
  .list((r) => ({
    columns: [r.number, r.company_id, r.status, r.issued_at, r.valid_until, r.total, ...(currency === undefined ? [r.currency_code] : [])],
    sort: [[r.issued_at, 'desc']],
    search: [r.number],
  }))
  .filters((r, w) => [w.facets(r.status), w.dateRange(r.issued_at, { presets: ['30d', '90d', 'quarter', 'year'] })])
  .layout((r) => [
    l.section('Quote details', [r.company_id, r.person_id, r.status, r.issued_at, r.valid_until, ...(currency === undefined ? [r.currency_code] : []), r.notes], {
      help: 'Who the quote is for and how long it stands.',
    }),
    l.section('Totals', [r.tax_rate_id, r.vat_rate, r.subtotal, r.vat, r.total], {
      help: 'Calculated from the quote lines. The VAT rate applies to the whole quote.',
    }),
    l.section("Customer's choice", [r.chosen_option_id], {
      help: 'Pick and save the option the customer wants. Then you can mark the quote as accepted.',
      when: 'option_count > 0',
    }),
    l.related('Options', {
      resource: 'quote_options',
      field: 'quote_id',
      columns: ['name', 'recommended', 'subtotal', 'total'],
      help: 'Two or more offers to choose from, such as Good, Better and Best. Leave it empty for a quote with one offer.',
    }),
    l.related('Lines', {
      resource: 'quote_lines',
      field: 'quote_id',
      lines: true,
      help: 'What the quote offers. Edit a line in place, add one, or drag the handle to change the order; Save applies it all.',
    }),
    l.sidebar([r.status, r.total]),
  ])
  .saveFeedback('button')
  .actions((a) => [
    a.create('add_option', {
      label: 'Add option',
      icon: 'plus',
      when: "status = 'draft' OR status = 'sent'",
      resource: 'quote_options',
      values: { quote_id: '{{id}}', name: '{{@form.name}}', description: '{{@form.description}}' },
      inputs: (i) => [
        i.text('name', { label: 'Name', help: 'What the customer calls it by, such as Good, Better or Best.' }),
        i.text('description', { label: 'Description', help: 'What sets this option apart.', multiline: true, optional: true }),
      ],
    }),
    a.link('send', { label: 'Send to customer', icon: 'send', href: 'mailto:{{company_email}}?subject=Quote%20{{number}}' }),
    a.update('mark_sent', { label: 'Mark as sent', icon: 'send', set: { status: 'sent' }, when: "status = 'draft'" }),
    a.update('accept', { label: 'Mark as accepted', set: { status: 'accepted' }, when: "status = 'sent' AND (option_count = 0 OR chosen_option_id:*)" }),
    a.update('decline', { label: 'Mark as declined', icon: 'ban', set: { status: 'declined' }, when: "status = 'sent'" }),
  ])
