import { extendResource, f, l } from '@protobase/schema'

/** The quote an order came from, which "Create order" on a quote fills in. */
export const orderQuote = extendResource('orders', {
  fields: { quote_id: f.relation('quotes').optional().filterable().sortable() },
  fieldViews: (field) => [field('quote_id').label('Quote').help('The quote this order came from, if any. A new order without lines takes the lines of the quote.')],
  layout: (field) => [l.section('From quote', [field('quote_id')])],
})
