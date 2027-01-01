import { f, resource } from '@protobase/schema'

/**
 * sales.quote_options. Unique: (quote_id, position), and one recommended per quote. The database puts an option without
 * a position last and keeps its totals in step with its lines and those in every option.
 */
export const quoteOptions = resource('quote_options')
  .table('sales.quote_options')
  .fields({
    id: f.bigint().readOnly().filterable().sortable().dbDefault(),
    quote_id: f.relation('quotes').filterable().sortable(),
    organization_id: f.text().readOnly(),
    position: f.integer().sortable().dbDefault(),
    name: f.text().min(1),
    description: f.text().optional(),
    recommended: f.boolean().default(false),
    subtotal: f.decimal({ precision: 14, scale: 2 }).readOnly().default('0'),
    vat: f.decimal({ precision: 14, scale: 2 }).readOnly().default('0'),
    total: f.decimal({ precision: 14, scale: 2 }).readOnly().default('0'),
    created_at: f.timestamp().readOnly().dbDefault(),
    updated_at: f.timestamp().readOnly().dbDefault(),
  })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
  .position((r) => r.position, { within: (r) => r.quote_id })
  // Whoever may not read a quote reads none of its options
  .parent((r) => r.quote_id, 'read')
