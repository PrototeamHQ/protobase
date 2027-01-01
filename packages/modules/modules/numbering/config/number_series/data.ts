import { f, resource } from '@protobase/schema'

/** core.number_series. Unique: (organization_id, name, year). core.next_number() takes the next number of one. */
export const numberSeries = resource('number_series')
  .table('core.number_series')
  .fields({
    id: f.integer().readOnly().filterable().sortable().dbDefault(),
    organization_id: f.text().readOnly(),
    name: f.text().min(1).filterable().sortable(),
    year: f.integer(),
    prefix: f.text(),
    digits: f.integer().min(1).max(12).default(6),
    last_number: f.integer().min(0).default(0),
    created_at: f.timestamp().readOnly().dbDefault(),
    updated_at: f.timestamp().readOnly().dbDefault(),
  })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
