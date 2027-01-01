import { extendResource, f, l, type AccessContext } from '@protobase/schema'

// An order takes the lines and prices of the quote it names, so naming one needs the right to read every quote and its lines.
const readsEvery = (ctx: AccessContext) => ['quotes.read', 'quote_lines.read'].every((right) => ctx.holds?.(right) ?? false)

/** The quote an order came from, which "Create order" on a quote fills in. */
export const orderQuote = extendResource('orders', {
  fields: { quote_id: f.relation('quotes').optional().filterable().sortable().access({ create: readsEvery, update: readsEvery }) },
  fieldViews: (field) => [field('quote_id').label('Quote').help('The quote this order came from, if any. A new order without lines takes the lines of the quote.')],
  layout: (field) => [l.section('From quote', [field('quote_id')])],
})
