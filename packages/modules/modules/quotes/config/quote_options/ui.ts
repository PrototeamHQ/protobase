import { l, view } from '@protobase/schema'
import { amountIn, type QuoteMoney } from '../money'
import type { quoteOptions } from './data'

export const quoteOptionsViewIn = (money: QuoteMoney) => view<typeof quoteOptions>('quote_options')
  .title((r) => r.name)
  .nav({ hidden: true })
  .names({ singular: 'Option', plural: 'Options' })
  .fields((r) => ({
    quote_id: r.quote_id.label('Quote'),
    name: r.name.help('What the customer calls it by, such as Good, Better or Best.'),
    description: r.description.help('What sets this option apart.').multiline(),
    recommended: r.recommended.help('The option you advise. A quote has one at most.'),
    subtotal: amountIn(money)(r.subtotal),
    vat: amountIn(money)(r.vat.label('VAT')),
    total: amountIn(money)(r.total.help('Its own lines and those without an option, plus VAT.')),
  }))
  .list((r) => ({ columns: [r.name, r.recommended, r.subtotal, r.total] }))
  .layout((r) => [
    l.section('Option', [r.quote_id, r.name, r.description, r.recommended]),
    l.section('Totals', [r.subtotal, r.vat, r.total]),
    l.related('Lines of this option', { resource: 'quote_lines', field: 'option_id', columns: ['description', 'quantity', 'unit_price', 'line_total'] }),
  ])
