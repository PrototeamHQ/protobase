import { describe, expect, it } from 'vitest'
import { ApiError } from '@protobase/client'
import { errorText, failureErrors, holdsButton, openErrors, placedErrors } from './form-errors'
import { validationErrors } from './form-validation'

const problem = (extra: Record<string, unknown>) => new ApiError({ type: 'urn:protobase:problem:from-refused', title: 'Forbidden', status: 403, detail: 'You may not send from a@example.com', ...extra })
const texts = { locale: 'en', messages: { 'errors.from-refused': 'Not from {from}', 'errors.required': '{label} is needed' } }

describe('form errors', () => {
  it("takes a problem's errors by field, or the problem itself by its slug", () => {
    expect(failureErrors(problem({ errors: [{ field: 'from', code: 'from-refused', params: { from: 'a@example.com' }, message: 'Refused' }] }))).toEqual([{ field: 'from', code: 'from-refused', params: { from: 'a@example.com' }, message: 'Refused' }])
    expect(failureErrors(problem({}))).toEqual([{ code: 'from-refused', message: 'You may not send from a@example.com' }])
  })

  it('keeps a failure that is no problem for the error banner', () => {
    const lost = new TypeError('Failed to fetch')
    expect(failureErrors(lost)).toEqual([{ message: 'Failed to fetch', failure: lost }])
  })

  it("words an error by the app's text for its code, else the built-in words, else its message", () => {
    expect(errorText({ code: 'from-refused', params: { from: 'a@example.com' }, message: 'Refused' }, texts)).toBe('Not from a@example.com')
    expect(errorText({ code: 'invalid-recipient', message: 'Give one address' }, texts)).toBe('Give one address')
    expect(errorText({ code: 'other', message: 'Server words' }, undefined, 'Built-in words')).toBe('Built-in words')
  })

  it('places errors under the inputs they name and keeps the rest for the container', () => {
    const errors = [{ field: 'from', message: 'a' }, { field: 'number', message: 'b' }, { message: 'c' }]
    expect(placedErrors(errors, new Set(['from']))).toEqual({ byInput: { from: [{ field: 'from', message: 'a' }] }, rest: [{ field: 'number', message: 'b' }, { message: 'c' }] })
  })

  it('places errors under an input whose name an object has, such as constructor', () => {
    expect(placedErrors([{ field: 'constructor', message: 'a' }], new Set(['constructor'])).byInput.constructor).toEqual([{ field: 'constructor', message: 'a' }])
  })

  it('holds nothing up with the check of an input that no longer draws, and keeps the reads and the last call', () => {
    const sources = { checks: [{ field: 'amount', message: 'a' }, { field: 'to', message: 'b' }], reads: { preview: [{ message: 'c' }] }, call: [{ field: 'amount', message: 'd' }] }
    expect(openErrors(sources, new Set(['to'])).map(({ message }) => message)).toEqual(['b', 'c', 'd'])
  })

  it("holds the button for an input's check and a read's problem, not for the last call's", () => {
    const none = { checks: [], reads: {}, call: [] }
    expect(holdsButton({ ...none, call: [{ message: 'refused' }] }, new Set())).toBe(false)
    expect(holdsButton({ ...none, checks: [{ field: 'to', message: 'needed' }] }, new Set(['to']))).toBe(true)
    expect(holdsButton({ ...none, reads: { preview: [{ message: 'down' }] } }, new Set())).toBe(true)
  })

  it('refuses an empty required answer and one that is no email address or number', () => {
    const rules = new Map([
      ['from', { label: 'From', required: true }],
      ['to', { label: 'To', required: false, type: 'email' as const }],
      ['days', { label: 'Days', required: false, type: 'number' as const }],
      ['note', { label: 'Note', required: false }],
    ])
    expect(validationErrors(rules, { from: '', to: 'nobody', days: 'x' }).map(({ field, code }) => [field, code])).toEqual([['from', 'required'], ['to', 'invalid-email'], ['days', 'invalid-number']])
    expect(validationErrors(rules, { from: 'a', to: 'a@example.com', days: '3' })).toEqual([])
    expect(errorText(validationErrors(rules, {})[0]!, texts)).toBe('From is needed')
  })
})
