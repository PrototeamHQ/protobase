import { f, resource } from '@protobase/schema'

/** core.tax_rates. Unique: (organization_id, name), and one default per organization */
export const taxRates = resource('tax_rates')
  .table('core.tax_rates')
  .fields({
    id: f.integer().readOnly().filterable().sortable().dbDefault(),
    organization_id: f.text().readOnly(),
    name: f.text().min(1).filterable().sortable(),
    rate: f.decimal({ precision: 4, scale: 2 }),
    is_default: f.boolean().default(false),
    created_at: f.timestamp().readOnly().dbDefault(),
    updated_at: f.timestamp().readOnly().dbDefault(),
  })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
