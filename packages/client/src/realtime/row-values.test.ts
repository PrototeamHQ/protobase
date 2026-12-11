import { describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import { rowValues } from './row-values'

const rows = resource('rows')
  .table('rows')
  .fields({ id: f.bigint().readOnly(), count: f.integer(), price: f.decimal({ precision: 10, scale: 2 }), done: f.boolean(), data: f.json(), at: f.timestamp(), title: f.text() })
  .primaryKey((r) => r.id)
  .toModel()

describe('rowValues', () => {
  it("types each text value as its column's field, as Postgres writes the row as JSON", () => {
    expect(rowValues(rows, { id: '9', count: '3', price: '12.50', done: 't', data: '{"a":[1]}', at: '2026-11-27 04:08:53.549413+00', title: '42' })).toEqual({
      id: 9,
      count: 3,
      price: 12.5,
      done: true,
      data: { a: [1] },
      at: '2026-11-27T04:08:53.549413+00:00',
      title: '42',
    })
  })

  it('keeps null, and a column without a field as it came', () => {
    expect(rowValues(rows, { count: null, extra: 'x' })).toEqual({ count: null, extra: 'x' })
    expect(rowValues(rows, undefined)).toEqual({})
  })
})
