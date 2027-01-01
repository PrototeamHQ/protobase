import { describe, expect, it } from 'vitest'
import type { FieldModel } from '../model'
import { convertCell } from './convert-cell'
import { jsonCell, parseExactJson } from './exact-json'

const field = (type: string, extra: Partial<FieldModel> = {}) => ({ name: 'x', column: 'x', type, nullable: true, ...extra }) as FieldModel
const convert = (type: string, value: unknown, extra: Partial<FieldModel> = {}) => convertCell(field(type, extra), undefined, jsonCell(value), { decimal: '.', dateOrder: 'dmy' })

describe('converting a JSON value to a field', () => {
  it('gives the value as the API takes it', () => {
    expect(convert('integer', 7)).toEqual({ ok: true, value: 7 })
    expect(convert('decimal', 0.25)).toEqual({ ok: true, value: '0.25' })
    expect(convert('date', '2026-04-03')).toEqual({ ok: true, value: '2026-04-03' })
    expect(convert('text', undefined)).toEqual({ ok: true, value: null })
  })

  it('keeps the parts of a second of a time, as far as a database does', () => {
    expect(convert('timestamp', '2026-04-03T10:30:00.123Z')).toEqual({ ok: true, value: '2026-04-03T10:30:00.123Z' })
    expect(convert('timestamp', '2026-04-03T10:30:00.5+02:00')).toEqual({ ok: true, value: '2026-04-03T08:30:00.500Z' })
    expect(convert('timestamp', '2026-04-03T10:30:00.123456789Z')).toEqual({ ok: true, value: '2026-04-03T10:30:00.123456Z' })
    expect(convert('timestamp', '2026-04-03T10:30:00Z')).toEqual({ ok: true, value: '2026-04-03T10:30:00.000Z' })
  })

  it('keeps the digits of a number too large for JavaScript', () => {
    const { id } = parseExactJson('{"id":12345678901234567890}') as { id: unknown }
    expect(convert('bigint', id)).toEqual({ ok: true, value: '12345678901234567890' })
  })

  it('keeps every digit of a whole number in scientific notation, as a number and as text', () => {
    expect(parseExactJson('[9007199254740992, 9007199254740993e0, 9007199254740993.0, 1.5e3, 0.5]')).toEqual(['9007199254740992', '9007199254740993', '9007199254740993', 1500, 0.5])
    expect(convert('bigint', '9007199254740993e0')).toEqual({ ok: true, value: '9007199254740993' })
    expect(convert('bigint', '-0.0012e5')).toEqual({ ok: true, value: '-120' })
    expect(convert('decimal', '12.50e-3')).toEqual({ ok: true, value: '0.0125' })
  })

  it('refuses a number or a zone past what there is', () => {
    const infinite = parseExactJson('1e999')
    for (const value of [infinite, '1e999', Infinity]) {
      for (const type of ['bigint', 'integer', 'decimal']) expect(convert(type, value)).toMatchObject({ ok: false, problem: { id: 'notNumber' } })
    }
    expect(convert('timestamp', '2026-04-03T10:30:00+99:99')).toMatchObject({ ok: false, problem: { id: 'notDate' } })
  })

  it('reads a time that names no zone in the zone it is given', () => {
    const at = (value: string) => convertCell(field('timestamp'), undefined, value, { decimal: '.', dateOrder: 'dmy', zone: 'UTC' })
    expect(at('2026-04-03 10:30:00')).toEqual({ ok: true, value: '2026-04-03T10:30:00.000Z' })
    expect(at('2026-04-03T10:30:00+02:00')).toEqual({ ok: true, value: '2026-04-03T08:30:00.000Z' })
  })

  it('names the text of a problem and its values, in no language', () => {
    expect(convert('integer', '1.5')).toEqual({ ok: false, problem: { id: 'notWholeNumber', values: { cell: '“1.5”' } } })
    expect(convert('enum', 'lost', { enumValues: ['open', 'in_progress'] })).toEqual({ ok: false, problem: { id: 'notOneOf', values: { cell: '“lost”', values: 'open, in_progress' } } })
    expect(convert('text', null, { nullable: false })).toEqual({ ok: false, problem: { id: 'emptyRequired', values: {} } })
  })
})
