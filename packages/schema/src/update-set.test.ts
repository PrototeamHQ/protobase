import { describe, expect, it } from 'vitest'
import { nowFields, updateSetErrors, updateSetInput, updateValues } from './update-set'

const now = new Date('2026-12-19T10:00:00.000Z')

describe('updateValues', () => {
  it('writes literals and the typed answers, null for an empty one', () => {
    expect(updateValues({ status: 'answered', answer: '{{answer}}', count: '{{count}}' }, { answer: 'Yes', count: null }, now)).toEqual({ status: 'answered', answer: 'Yes', count: null })
  })
  it('leaves out the field of a hidden input', () => {
    expect(updateValues({ status: 'open', answer: '{{answer}}' }, {}, now)).toEqual({ status: 'open' })
  })
  it('writes text that only contains braces as it is', () => {
    expect(updateValues({ note: 'a {{b}} c' }, {}, now)).toEqual({ note: 'a {{b}} c' })
  })
  it('writes the moment it runs for {{@now}}', () => {
    expect(updateValues({ maintenance_since: '{{@now}}', paused_at: '{{ @now }}', note: 'since {{@now}}' }, {}, now)).toEqual({ maintenance_since: '2026-12-19T10:00:00.000Z', paused_at: '2026-12-19T10:00:00.000Z', note: 'since {{@now}}' })
    expect(nowFields({ maintenance_since: '{{@now}}', status: 'maintenance' })).toEqual(['maintenance_since'])
  })
})

describe('updateSetErrors', () => {
  it('flags a placeholder that names no input', () => {
    expect(updateSetErrors({ answer: '{{nope}}' }, [{ name: 'answer', kind: 'text', label: 'Answer', required: true }])).toEqual(['set "answer" names input "nope", which it does not ask for'])
    expect(updateSetErrors({ answer: '{{nope}}' })).toHaveLength(1)
  })
  it('accepts literals and named inputs', () => {
    expect(updateSetErrors({ answer: '{{answer}}', status: 'done' }, [{ name: 'answer', kind: 'text', label: 'Answer', required: true }])).toEqual([])
  })
})

describe('updateSetInput', () => {
  it('names the input a set value is exactly, and none for a literal, the moment or a missing field', () => {
    const set = { verdict_note: '{{note}}', status: 'done', decided_at: '{{@now}}' }
    expect(updateSetInput(set, 'verdict_note')).toBe('note')
    expect(updateSetInput(set, 'status')).toBeUndefined()
    expect(updateSetInput(set, 'decided_at')).toBeUndefined()
    expect(updateSetInput(set, 'other')).toBeUndefined()
  })
})
