import { describe, expect, it } from 'vitest'
import { rowValues } from './row-values'

const columns = { id: 'int8', count: 'int4', price: 'numeric', done: 'bool', data: 'jsonb', at: 'timestamptz', title: 'text' }

describe('rowValues', () => {
  it("types each text value as its column's type, as Postgres writes the row as JSON", () => {
    expect(rowValues(columns, { id: '9', count: '3', price: '12.50', done: 't', data: '{"a":[1]}', at: '2026-11-27 04:08:53.549413+00', title: '42' })).toEqual({
      id: 9,
      count: 3,
      price: 12.5,
      done: true,
      data: { a: [1] },
      at: '2026-11-27T04:08:53.549413+00:00',
      title: '42',
    })
  })

  it('keeps null, and a column without a type as it came', () => {
    expect(rowValues(columns, { count: null, extra: 'x' })).toEqual({ count: null, extra: 'x' })
    expect(rowValues(columns, undefined)).toEqual({})
  })
})
