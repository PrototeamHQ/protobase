import { describe, expect, it } from 'vitest'
import { validationErrors, type InputRule } from './form-validation'

const check = (rule: InputRule, value: unknown) => validationErrors(new Map([['field', rule]]), { field: value }).map((error) => error.code)

describe('the checks of a typed confirmation and a checklist', () => {
  it('refuse a confirmation until what is typed is its text, spaces around it aside', () => {
    expect(check({ label: 'Name', required: false, matches: 'shop' }, 'shap')).toEqual(['not-typed'])
    expect(check({ label: 'Name', required: false, matches: 'shop' }, undefined)).toEqual(['not-typed'])
    expect(check({ label: 'Name', required: false, matches: 'shop' }, ' shop ')).toEqual([])
  })

  it('refuse a checklist that must be ticked in full with a box left, and a required one with none', () => {
    const all = { label: 'Boxes', required: false, every: ['a', 2] }
    expect(check(all, ['a'])).toEqual(['not-all-ticked'])
    expect(check(all, ['2', 'a'])).toEqual([])
    expect(check({ label: 'Boxes', required: true }, [])).toEqual(['required'])
    expect(check({ label: 'Boxes', required: false }, [])).toEqual([])
  })
})

describe('the check of a date input', () => {
  it('refuses a text that is no day of the calendar as YYYY-MM-DD, and takes one that is', () => {
    const date = { label: 'Issued on', required: false, type: 'date' as const }
    expect(['2026-12-19', '2028-02-29'].map((value) => check(date, value))).toEqual([[], []])
    expect(['19-12-2026', '2026-12-1', '2026-02-30', '2026-13-01', '2026-12-19T10:00:00Z', 'today'].map((value) => check(date, value))).toEqual(Array(6).fill(['invalid-date']))
  })

  it('leaves an empty optional date be and refuses an empty required one', () => {
    expect(check({ label: 'Due on', required: false, type: 'date' }, '')).toEqual([])
    expect(check({ label: 'Due on', required: true, type: 'date' }, '')).toEqual(['required'])
  })
})

describe('the check of an input that shows no label', () => {
  it('says it is required in words that name no label', () => {
    const [error] = validationErrors(new Map([['field', { label: '', required: true }]]), { field: [] })
    expect(error?.code).toBe('required')
    expect(error?.message).toBe('Required')
  })
})

describe('the checks of a pattern and of an answer that must change', () => {
  it('refuse an answer that does not match the pattern, in its own words, and one left as it started', () => {
    const name = { label: 'Name', required: true, pattern: '^[a-z0-9-]+$', patternText: 'Use small letters, digits and -', unchanged: 'mac-mini' }
    expect(validationErrors(new Map([['field', name]]), { field: 'Mac Mini' })).toEqual([expect.objectContaining({ code: 'invalid-pattern', message: 'Use small letters, digits and -' })])
    expect(check(name, 'mac-mini')).toEqual(['unchanged'])
    expect(check(name, 'mac-mini-2')).toEqual([])
  })
})

describe('the checks of a fewest length and of a pick left out', () => {
  it('refuse an answer too short in the browser’s words, or Protobase’s without them, and say a missing pick in the app’s', () => {
    const reason = { label: 'Reason', required: true, minLength: 10 }
    expect(validationErrors(new Map([['reason', reason]]), { reason: 'Too short' })).toEqual([expect.objectContaining({ code: 'too-short', message: 'Use at least 10 characters' })])
    expect(validationErrors(new Map([['reason', { ...reason, minLengthText: 'Please lengthen this text to 10 characters or more.' }]]), { reason: 'Too short' })).toEqual([expect.objectContaining({ message: 'Please lengthen this text to 10 characters or more.' })])
    expect(check(reason, 'Long enough now')).toEqual([])
    const person = { label: 'Person', required: true, requiredText: 'Pick the person from the app’s users' }
    expect(validationErrors(new Map([['person', person]]), {})).toEqual([expect.objectContaining({ code: 'required', message: 'Pick the person from the app’s users' })])
  })
})

describe('the checks of several patterns', () => {
  it('refuse the answer trimmed and lowercased by the first pattern it fails, in its own words', () => {
    const address = { label: 'Address', required: true, requiredText: 'Choose an address', checkAs: 'trimmed-lowercase' as const, patterns: [{ match: '^[a-z0-9-]{1,63}$', text: 'Use lowercase letters, digits and hyphens' }, { match: '^(?!.*--)', text: 'Use one hyphen at a time' }] }
    const said = (value: string) => validationErrors(new Map([['address', address]]), { address: value }).map((error) => error.message)
    expect(said('')).toEqual(['Choose an address'])
    expect(said('  My-Shop ')).toEqual([])
    expect(said('my shop')).toEqual(['Use lowercase letters, digits and hyphens'])
    expect(said('my--shop')).toEqual(['Use one hyphen at a time'])
    // The current address typed in capitals or with spaces is unchanged
    const kept = { ...address, unchanged: 'shop' }
    expect(validationErrors(new Map([['address', kept]]), { address: ' SHOP ' }).map((error) => error.code)).toEqual(['unchanged'])
  })
})
