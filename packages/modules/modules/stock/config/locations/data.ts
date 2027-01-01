import { f, resource } from '@protobase/schema'

/** inventory.locations. Unique: (warehouse_id, code) */
export const locations = resource('locations')
  .table('inventory.locations')
  .fields({
    id: f.integer().readOnly().filterable().sortable().dbDefault(),
    organization_id: f.text().readOnly(),
    warehouse_id: f.relation('warehouses').filterable().sortable(),
    code: f.text().filterable().sortable(),
    name: f.text().optional(),
    created_at: f.timestamp().readOnly().dbDefault(),
    updated_at: f.timestamp().readOnly().dbDefault(),
  })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
