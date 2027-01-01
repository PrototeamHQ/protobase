import { f, resource } from '@protobase/schema'

/** sales.quote_lines. Unique: (quote_id, position) */
export const quoteLines = resource('quote_lines')
  .table('sales.quote_lines')
  .fields({
    id: f.bigint().readOnly().filterable().sortable().dbDefault(),
    quote_id: f.relation('quotes').filterable().sortable(),
    organization_id: f.text().readOnly(),
    // Empty for a line in every option, and for every line of a quote without options
    option_id: f.relation('quote_options').optional().filterable().sortable(),
    position: f.integer().sortable(),
    description: f.text(),
    quantity: f.integer(),
    unit_price: f.decimal({ precision: 12, scale: 2 }),
    line_total: f.decimal({ precision: 14, scale: 2 }).optional().readOnly(),
    created_at: f.timestamp().readOnly().dbDefault(),
    updated_at: f.timestamp().readOnly().dbDefault(),
  })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
  .position((r) => r.position, { within: (r) => r.quote_id })
  // Whoever may not read a quote, such as a customer another one's, reads none of its lines
  .parent((r) => r.quote_id, 'read')
