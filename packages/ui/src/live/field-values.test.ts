import { describe, expect, it } from 'vitest'
import type { FieldModel } from '@protobase/schema'
import { setAppLocale, setFallbackLocale } from '../locale/active-locale'
import { differs, fromDraft, isEditable, isRequiredOnEdit, comparedValue, toDraft, toFieldDraft, toPatchValue } from './field-values'

const field = (type: FieldModel['type'], extra: Partial<FieldModel> = {}) =>
  ({ name: 'x', column: 'x', type, nullable: false, readOnly: false, filterable: false, sortable: false, aliases: [], ...extra }) as FieldModel

describe('field values', () => {
  it('compares a number as it is sent, whatever the language it is typed in', () => {
    expect(comparedValue(field('decimal'), '35,5', ',')).toBe('35.5')
    expect(comparedValue(field('decimal'), ' 1.234,000001 ', ',')).toBe('1234.000001')
    expect(comparedValue(field('integer'), '1,234', '.')).toBe('1234')
    // What is no number yet, and what is none at all, stay as they are
    expect(comparedValue(field('decimal'), '35,', ',')).toBe('35,')
    expect(comparedValue(field('text'), '35,5', ',')).toBe('35,5')
    expect(comparedValue(field('integer'), 7, ',')).toBe(7)
    expect(comparedValue(undefined, '35,5', ',')).toBe('35,5')
  })

  it('compares what it sends, also of a text that is no number', () => {
    for (const decimal of [',', '.'] as const) for (const typed of ['35,5', '35.5', ' 1.234,5 ', '1,234', '-0,5', '35,', ' 35,x ', 'abc', '', '  ']) {
      const sent = toPatchValue(field('decimal'), typed, decimal)
      expect(comparedValue(field('decimal'), typed, decimal), `${typed} with ${decimal}`).toBe(sent ?? '')
    }
  })

  it('goes by the language of the app, not of the browser', () => {
    try {
      // The browser's, which the app starts in, and the one its /meta sets for everyone
      setFallbackLocale('en')
      setAppLocale('nl')
      expect([comparedValue(field('decimal'), '35,5'), toPatchValue(field('decimal'), '35,5')]).toEqual(['35.5', '35.5'])
      setFallbackLocale('nl')
      setAppLocale('en')
      expect([comparedValue(field('decimal'), '1,234'), toPatchValue(field('decimal'), '1,234')]).toEqual(['1234', '1234'])
    } finally {
      setFallbackLocale('en')
      setAppLocale(undefined)
    }
  })

  it('turns stored values into draft text', () => {
    expect(toDraft(field('text'), null)).toBe('')
    expect(toDraft(field('decimal'), '12.50', '.')).toBe('12.50')
    expect(toDraft(field('integer'), 7)).toBe('7')
  })

  it('writes a stored decimal as the language of the app reads it back, and no other value', () => {
    expect(toDraft(field('decimal'), '1.234', ',')).toBe('1,234')
    expect(toFieldDraft(field('decimal'), 1.5, ',')).toBe('1,5')
    for (const other of ['text', 'date', 'currency'] as const) expect(toDraft(field(other), '1.234', ',')).toBe('1.234')
    for (const decimal of [',', '.'] as const) for (const stored of ['1.234', '-0.125', '12.50', '1234.567', '1234567.891', '7', '0.000001', '12345678901234567890.123']) {
      const draft = toFieldDraft(field('decimal'), stored, decimal)
      expect([toPatchValue(field('decimal'), draft, decimal), differs(field('decimal'), draft, stored, decimal)], `${stored} with ${decimal}`).toEqual([stored, false])
    }
  })

  it('sends integers as numbers and decimals as text', () => {
    expect(toPatchValue(field('integer'), '12')).toBe(12)
    expect(toPatchValue(field('decimal'), ' 12.50 ')).toBe('12.50')
    expect(toPatchValue(field('boolean'), true)).toBe(true)
  })

  it("reads a number as typed in the browser's language, and leaves other text for the server to refuse", () => {
    expect(toPatchValue(field('decimal'), '12,50', ',')).toBe('12.50')
    expect(toPatchValue(field('decimal'), '1.234,5', ',')).toBe('1234.5')
    expect(toPatchValue(field('decimal'), '12.50', ',')).toBe('12.50')
    expect(toPatchValue(field('integer'), '1.234', ',')).toBe(1234)
    expect(toPatchValue(field('decimal'), '1,234.5', '.')).toBe('1234.5')
    expect(toPatchValue(field('decimal'), '12,50', '.')).toBe('12,50')
    expect(toPatchValue(field('decimal'), '12,50 abc', ',')).toBe('12,50 abc')
    expect(toPatchValue(field('text'), '12,50', ',')).toBe('12,50')
    expect(fromDraft(field('decimal'), '0,5', ',')).toBe('0.5')
  })

  it('compares a number typed with a comma by its value', () => {
    expect(differs(field('decimal'), '12,50', '12.50', ',')).toBe(false)
    expect(differs(field('decimal'), '12,75', '12.50', ',')).toBe(true)
  })

  it("sends a relation's chosen key as it was chosen, a number or text", () => {
    expect(toPatchValue(field('relation'), 7)).toBe(7)
    expect(toPatchValue(field('relation'), 'task-7')).toBe('task-7')
    expect(differs(field('relation'), 7, 7)).toBe(false)
    expect(differs(field('relation'), 8, 7)).toBe(true)
  })

  it('sends null for an emptied optional field', () => {
    expect(toPatchValue(field('text', { nullable: true }), '')).toBeNull()
    expect(toPatchValue(field('text'), '')).toBe('')
  })

  it('requires a value on the form for a written field that may not be null, defaults included', () => {
    expect(isRequiredOnEdit(field('text'))).toBe(true)
    expect(isRequiredOnEdit(field('enum', { default: { value: 'open' } }))).toBe(true)
    expect(isRequiredOnEdit(field('text', { nullable: true }))).toBe(false)
    expect(isRequiredOnEdit(field('text', { readOnly: true }))).toBe(false)
    expect(isRequiredOnEdit(field('boolean'))).toBe(false)
  })

  it("gives a field type's editor the value a draft stands for, and takes a value back as a draft", () => {
    expect(fromDraft(field('integer'), '4')).toBe(4)
    expect(fromDraft(field('integer'), ' ')).toBeNull()
    expect(fromDraft(field('text'), '')).toBeNull()
    expect(fromDraft(field('boolean'), '')).toBe(false)
    expect(fromDraft(field('enum'), 'paid')).toBe('paid')
    expect(toFieldDraft(field('integer'), 4)).toBe('4')
    expect(toFieldDraft(field('integer'), null)).toBe('')
    expect(toFieldDraft(field('boolean'), 1)).toBe(true)
  })

  it('compares decimals by value', () => {
    expect(differs(field('decimal'), '12.5', '12.50')).toBe(false)
    expect(differs(field('decimal'), '12.6', '12.50')).toBe(true)
    expect(differs(field('text'), 'a', 'a')).toBe(false)
  })

  it('does not edit read-only, key and structured fields', () => {
    expect(isEditable(field('text'))).toBe(true)
    expect(isEditable(field('text', { readOnly: true }))).toBe(false)
    expect(isEditable(field('relation'))).toBe(false)
    expect(isEditable(field('json'))).toBe(false)
  })

  it('edits JSON only through a field type the view chooses, and sends it as the value it holds', () => {
    const members = { widget: { name: 'members' } }
    expect(isEditable(field('json'), members)).toBe(true)
    expect(isEditable(field('json', { readOnly: true }), members)).toBe(false)
    expect(isEditable(field('timestamp'), members)).toBe(false)
    const ids = field('json', { nullable: true })
    expect(toPatchValue(ids, toFieldDraft(ids, ['u-1', 'u-2']))).toEqual(['u-1', 'u-2'])
    expect(fromDraft(ids, toFieldDraft(ids, []))).toEqual([])
    expect(fromDraft(ids, toFieldDraft(ids, null))).toBeNull()
    expect(toPatchValue(ids, 'not json')).toBe('not json')
    expect(differs(ids, toFieldDraft(ids, ['u-1']), ['u-1', 'u-2'])).toBe(true)
    expect(differs(ids, toFieldDraft(ids, ['u-1']), ['u-1'])).toBe(false)
  })
})
