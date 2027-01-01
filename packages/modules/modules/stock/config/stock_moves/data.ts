import { f, resource } from '@protobase/schema'

/** inventory.stock_moves. Without a warehouse the database takes the location's, and it keeps the stock levels in step. */
export const stockMoves = resource('stock_moves')
  .table('inventory.stock_moves')
  .fields({
    id: f.bigint().readOnly().filterable().sortable().dbDefault(),
    organization_id: f.text().readOnly(),
    product_id: f.relation('products').filterable().sortable(),
    location_id: f.relation('locations').filterable().sortable(),
    warehouse_id: f.relation('warehouses').filterable().sortable().dbDefault(),
    kind: f.enum(['receipt', 'issue', 'transfer', 'adjustment']).filterable().sortable(),
    quantity: f.integer().filterable().sortable(),
    reference: f.text().optional(),
    moved_at: f.timestamp().filterable().sortable().dbDefault(),
    moved_by: f.text().readOnly().optional(),
  })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
  .author((r) => r.moved_by)
  .checks({
    stock_moves_quantity_sign: { label: 'A receipt adds stock, so its quantity is above zero. An issue removes it, so its quantity is below zero. No move has a quantity of zero.', field: 'quantity' },
  })
