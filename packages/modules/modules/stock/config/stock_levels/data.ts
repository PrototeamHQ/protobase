import { f, resource } from '@protobase/schema'

/** inventory.stock_levels: the sum of the stock moves per product and location, which only the database writes. */
export const stockLevels = resource('stock_levels')
  .table('inventory.stock_levels')
  .fields({
    product_id: f.relation('products').filterable().sortable(),
    location_id: f.relation('locations').filterable().sortable(),
    warehouse_id: f.relation('warehouses').filterable().sortable(),
    organization_id: f.text().readOnly(),
    quantity: f.integer().filterable().sortable(),
    updated_at: f.timestamp().readOnly().dbDefault(),
  })
  .primaryKey((r) => [r.product_id, r.location_id])
  .tenant((r) => r.organization_id)
  .access({ create: () => false, update: () => false, delete: () => false })
