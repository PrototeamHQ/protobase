import { l, view } from '@protobase/schema'
import type { stockMoves } from './data'

export const stockMovesView = view<typeof stockMoves>('stock_moves')
  .names({ singular: 'Stock move', plural: 'Stock moves' })
  .fields((r) => ({
    moved_at: r.moved_at.label('Moved at').format('absolute'),
    product_id: r.product_id.label('Product').scan({ by: 'sku' }),
    kind: r.kind.label('Type').help('A receipt adds stock and an issue removes it. A transfer is two moves: one out of a location, one into another.').format('badge')
      .valueLabels({ receipt: 'Receipt', issue: 'Issue', transfer: 'Transfer', adjustment: 'Adjustment' })
      .valueColors({ receipt: 'green', issue: 'blue', transfer: 'violet', adjustment: 'amber' }),
    quantity: r.quantity.help('Negative when it leaves the location.').format('signed'),
    location_id: r.location_id.label('Location').choices({ filter: 'warehouse_id = {{@form.warehouse_id}}', orderBy: 'code', detail: ['name'] }),
    warehouse_id: r.warehouse_id.label('Warehouse').help('Pick it first: the locations to choose from are its own.'),
    reference: r.reference.help('What it belongs to, such as an order or delivery number.').format('code'),
    moved_by: r.moved_by.label('Moved by user ID'),
  }))
  .list((r) => ({
    columns: [r.moved_at, r.product_id, r.kind, r.quantity, r.warehouse_id, r.location_id, r.reference],
    sort: [[r.moved_at, 'desc']],
  }))
  .filters((r, w) => [
    w.facets(r.kind),
    w.facets(r.warehouse_id),
    w.dateRange(r.moved_at, { presets: ['7d', '30d', '90d', 'quarter', 'year'] }),
    w.range(r.quantity, { histogram: true }),
  ])
  .layout((r) => [
    l.section('Stock move', [r.kind, r.product_id, r.warehouse_id, r.location_id, r.quantity, r.moved_at, r.reference, r.moved_by]),
  ])
  .chart((r) => ({ field: r.moved_at, range: '30d', granularity: 'day' }))
