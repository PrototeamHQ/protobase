import { describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import { qualifiedTable } from './computed-input'
import { rollupDefaultSql } from './rollup-sql'
import { rollupTargets } from './rollup-targets'

const orders = resource('orders')
  .table('orders')
  .fields({
    id: f.integer().readOnly(),
    line_count: f.integer().rollup({ from: 'lines', via: 'order_id', fn: 'count' }),
    total: f.decimal({ precision: 12, scale: 2 }).rollup({ from: 'lines', via: 'order_id', fn: 'sum', field: 'amount' }),
    smallest: f.decimal({ precision: 12, scale: 2 }).optional().rollup({ from: 'lines', via: 'order_id', fn: 'min', field: 'amount' }),
    largest: f.decimal({ precision: 12, scale: 2 }).optional().rollup({ from: 'lines', via: 'order_id', fn: 'max', field: 'amount' }),
    mean: f.decimal({ precision: 12, scale: 2 }).optional().rollup({ from: 'lines', via: 'order_id', fn: 'avg', field: 'amount' }),
  })
  .primaryKey((r) => r.id)
const lines = resource('lines').table('lines').fields({ id: f.integer().readOnly(), order_id: f.relation('orders'), amount: f.decimal({ precision: 12, scale: 2 }) }).primaryKey((r) => r.id)

const targets = rollupTargets([orders.toModel(), lines.toModel()], (model) => qualifiedTable(model.table))

describe('the rollup SQL', () => {
  it("sets a column's default to the rollup's value without records: 0 for count and sum, none for the others", () => {
    expect(Object.fromEntries(targets.map((target) => [target.field.name, rollupDefaultSql(target)]))).toEqual({
      line_count: 'alter table "public"."orders" alter column "line_count" set default 0',
      total: 'alter table "public"."orders" alter column "total" set default 0',
      smallest: 'alter table "public"."orders" alter column "smallest" drop default',
      largest: 'alter table "public"."orders" alter column "largest" drop default',
      mean: 'alter table "public"."orders" alter column "mean" drop default',
    })
  })
})
