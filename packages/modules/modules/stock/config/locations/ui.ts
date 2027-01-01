import { l, view } from '@protobase/schema'
import type { locations } from './data'

export const locationsView = view<typeof locations>('locations')
  .title((r) => r.code)
  .names({ singular: 'Location', plural: 'Locations' })
  .icon('warehouse')
  .fields((r) => ({
    warehouse_id: r.warehouse_id.label('Warehouse').help('Fixed once something moved in or out of the location.'),
    code: r.code.help('As written on the shelf, such as A-01-3.').format('code'),
  }))
  .list((r) => ({ columns: [r.code, r.name, r.warehouse_id] }))
  .filters((r, w) => [w.facets(r.warehouse_id)])
  .layout((r) => [
    l.section('Location', [r.warehouse_id, r.code, r.name]),
    l.related('Stock', { resource: 'stock_levels', field: 'location_id', columns: ['product_id', 'quantity'] }),
    l.related('Stock moves', { resource: 'stock_moves', field: 'location_id', sort: 'moved_at desc', columns: ['moved_at', 'product_id', 'kind', 'quantity', 'reference'] }),
  ])
