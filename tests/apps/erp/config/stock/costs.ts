import { extendResource, f } from '@protobase/schema'
import { roles } from '../roles'

/** What a moved product cost, which only roles with `costs.read` see. */
export const moveCosts = extendResource('stock_moves', {
  fields: { unit_cost: f.decimal({ precision: 12, scale: 2 }).optional().access({ read: roles.can('costs.read') }) },
  fieldViews: (field) => [field('unit_cost').label('Unit cost').prefix('€').currency('EUR').decimals(2)],
  columns: (field) => [field('unit_cost')],
  columnsBefore: 'reference',
})
