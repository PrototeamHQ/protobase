import { l, view } from '@protobase/schema'
import type { warehouses } from './data'

export const warehousesView = view<typeof warehouses>('warehouses')
  .title((r) => r.name)
  .names({ singular: 'Warehouse', plural: 'Warehouses' })
  .icon('warehouse')
  .fields((r) => ({
    code: r.code.format('code'),
    country_code: r.country_code.label('Country').help('The two-letter ISO code, such as NL.'),
  }))
  .list((r) => ({ columns: [r.code, r.name, r.city, r.country_code] }))
  .layout((r) => [
    l.section('Warehouse', [r.code, r.name, r.city, r.country_code]),
    l.related('Locations', { resource: 'locations', field: 'warehouse_id', sort: 'code', columns: ['code', 'name'] }),
  ])
