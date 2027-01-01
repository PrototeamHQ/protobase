import { f, resource } from '@protobase/schema'

/** inventory.warehouses. Unique: (organization_id, code) */
export const warehouses = resource('warehouses')
  .table('inventory.warehouses')
  .fields({
    id: f.integer().readOnly().filterable().sortable().dbDefault(),
    organization_id: f.text().readOnly(),
    code: f.text().filterable().sortable(),
    name: f.text(),
    city: f.text().optional(),
    country_code: f.country().optional(),
    created_at: f.timestamp().readOnly().dbDefault(),
    updated_at: f.timestamp().readOnly().dbDefault(),
  })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
