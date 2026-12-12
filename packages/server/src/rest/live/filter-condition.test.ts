import { describe, expect, it } from 'vitest'
import type { ColumnType } from './column-constant'
import { filterCondition } from './filter-condition'
import { parseFilter } from '../parse-filter'

const columns = new Map<string, ColumnType>([
  ['id', { type: 'int4', enum: false }],
  ['done', { type: 'bool', enum: false }],
  ['title', { type: 'text', enum: false }],
  ['data', { type: 'jsonb', enum: false }],
  ['weight', { type: 'float4', enum: false }],
  ['label', { type: 'text', enum: false, nondeterministic: true }],
])
const of = (...params: [string, string][]) => filterCondition(params.map(([key, value]) => parseFilter(key, value)), columns)

describe('filterCondition', () => {
  it("writes a read's filters as one condition on the row", () => {
    expect(of(['done', 'eq.false'])).toEqual({ eq: ['done', false] })
    expect(of(['id', 'gte.3'], ['title', 'neq.x'])).toEqual({ and: [{ gte: ['id', 3] }, { neq: ['title', 'x'] }] })
    expect(of(['id', 'in.(1,2)'])).toEqual({ in: ['id', [1, 2]] })
    expect(of(['title', 'is.null'])).toEqual({ is_null: 'title' })
    expect(of(['done', 'is.true'])).toEqual({ and: [{ not: { is_null: 'done' } }, { eq: ['done', true] }] })
    expect(of(['done', 'not.is.false'])).toEqual({ not: { and: [{ not: { is_null: 'done' } }, { eq: ['done', false] }] } })
    expect(of(['id', 'not.eq.1'])).toEqual({ not: { eq: ['id', 1] } })
    expect(of(['or', '(id.eq.1,title.eq.x)'])).toEqual({ or: [{ eq: ['id', 1] }, { eq: ['title', 'x'] }] })
    expect(of()).toBe(true)
  })

  it('refuses a filter the change stream has no form of', () => {
    expect(of(['title', 'like.*x*'])).toEqual({ refused: 'uses like, which the change stream has no form of' })
    expect(of(['title', 'gt.m'])).toEqual({ refused: 'compares title, of type text, with gt in a way the change stream does not' })
    expect(of(['data->>kind', 'eq.a'])).toEqual({ refused: 'reads a JSON path of data, which the change stream has no form of' })
    expect(of(['weight', 'lte.0.1'])).toEqual({ refused: 'compares weight, of type float4, with lte in a way the change stream does not' })
    expect(of(['label', 'neq.blocked'])).toEqual({ refused: 'compares label, of type text, with neq in a way the change stream does not' })
    expect(of(['label', 'in.(a,b)'])).toEqual({ refused: 'compares label with a list the change stream compares differently' })
    expect(of(['nope', 'eq.1'])).toEqual({ refused: 'names nope, which is no column of the table' })
  })
})
