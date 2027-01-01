import { view } from '@protobase/schema'
import type { stockLevels } from './data'

export const stockLevelsView = view<typeof stockLevels>('stock_levels')
  .names({ singular: 'Stock level', plural: 'Stock levels' })
  .icon('package')
  .fields((r) => ({
    product_id: r.product_id.label('Product'),
    location_id: r.location_id.label('Location'),
    warehouse_id: r.warehouse_id.label('Warehouse'),
    updated_at: r.updated_at.label('Last move').format('absolute'),
  }))
  .list((r) => ({ columns: [r.product_id, r.warehouse_id, r.location_id, r.quantity, r.updated_at] }))
  .filters((r, w) => [w.facets(r.warehouse_id), w.range(r.quantity)])
