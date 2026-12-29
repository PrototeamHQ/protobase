import { expect, it } from 'vitest'
import { validSection } from './consent-section'

it('accepts at most one covering option and only a boolean flag', () => {
  const first = { value: 'first', label: 'First', coversAll: true }
  const second = { value: 'second', label: 'Second', coversAll: true }
  expect(validSection({ title: 'Choose', options: [first, { ...second, coversAll: false }] })).toBe(true)
  expect(validSection({ title: 'Choose', options: [first, second] })).toBe(false)
  expect(validSection({ title: 'Choose', options: [{ ...first, coversAll: 'true' as never }] })).toBe(false)
  expect(validSection({ title: 'Choose', options: [first, { ...first, coversAll: false }] })).toBe(false)
})
