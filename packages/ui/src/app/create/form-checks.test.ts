import { describe, expect, it } from 'vitest'
import { checkProblems, isCountInRange } from './form-checks'

describe('checkProblems', () => {
  it('reads what is wrong by field, from an object or a list', () => {
    expect(checkProblems({ errors: { name: 'Use letters, digits and -', count: 7 } })).toEqual({ name: 'Use letters, digits and -' })
    expect(checkProblems({ errors: [{ field: 'network', message: 'A fixed address is for one machine' }, { message: 'no field' }] })).toEqual({ network: 'A fixed address is for one machine' })
  })

  it('reads nothing wrong from an answer without errors', () => {
    expect(checkProblems({})).toEqual({})
    expect(checkProblems(null)).toEqual({})
    expect(checkProblems({ errors: 'wrong' })).toEqual({})
  })
})

describe('isCountInRange', () => {
  it('takes a whole number from 1 to the most', () => {
    expect(isCountInRange(20, 20)).toBe(true)
    expect(isCountInRange(21, 20)).toBe(false)
    expect(isCountInRange(0, 20)).toBe(false)
    expect(isCountInRange(2.5, 20)).toBe(false)
    expect(isCountInRange(Number.NaN, 20)).toBe(false)
  })
})
