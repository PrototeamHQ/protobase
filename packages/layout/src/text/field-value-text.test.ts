import { describe, expect, it } from 'vitest'
import { Field } from '../blocks'
import { renderText } from './render-text'
import { tableMarkdown } from './table-text'

const record = { size: '1610612736', unshaped: true, shaped: false }
const fields = { size: { label: 'Size', format: 'bytes' as const }, unshaped: { label: 'Unshaped', format: 'icon' as const, iconLabel: 'Not shaped yet' }, shaped: { label: 'Shaped', format: 'icon' as const, iconLabel: 'Shaped' } }

describe('field formats in the text form', () => {
  it('reads a size in bytes in its binary unit, as the web shows it', () => {
    expect(renderText(Field({ source: 'size' }), { record, fields, locale: 'en' })).toBe('**Size**: 1.5 GiB')
  })

  it('reads decimal bytes and seconds as the web shows them', () => {
    expect(renderText(Field({ source: 'lag', label: 'Lag', format: 'decimal-bytes' }), { record: { lag: 1_500 }, locale: 'en' })).toBe('**Lag**: 1.5 KB')
    expect(renderText(Field({ source: 'paused', label: 'Paused', format: 'seconds' }), { record: { paused: 125_000 }, locale: 'en' })).toBe('**Paused**: 125.0 s')
  })

  it("reads a true icon as its label, and a false one as nothing", () => {
    expect(renderText(Field({ source: 'unshaped' }), { record, fields })).toBe('**Unshaped**: Not shaped yet')
    expect(renderText(Field({ source: 'shaped' }), { record, fields })).toBe('')
  })

  it("takes the block's own format over the view's", () => {
    expect(renderText(Field({ source: 'size', label: 'Raw', format: 'bytes' }), { record: { size: 2048 }, locale: 'en' })).toBe('**Raw**: 2.0 KiB')
  })

  it('reads table cells in their format', () => {
    const table = tableMarkdown({ columns: [{ name: 'size', label: 'Size', format: 'bytes' }, { name: 'unshaped', label: 'Unshaped', format: 'icon', iconLabel: 'Not shaped yet' }], rows: [record, { size: 10, unshaped: false }] })
    expect(table.split('\n').slice(2)).toEqual(['| 1.5 GiB | Not shaped yet |', '| 10 bytes |  |'])
  })
})
