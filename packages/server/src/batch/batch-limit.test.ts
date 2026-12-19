import { describe, expect, it } from 'vitest'
import { batchLimit } from './batch-limit'

describe('batchLimit', () => {
  it('takes 1000 operations unless the app sets another number', () => {
    expect(batchLimit(undefined)).toBe(1000)
    expect(batchLimit(2000)).toBe(2000)
  })

  it('reads the digits a value from the environment gives', () => {
    expect(batchLimit('500')).toBe(500)
  })

  it('stops the server on a limit that is not a whole number of 1 or more', () => {
    for (const value of ['abc', '', 0, -1, 1.5, Number.NaN, null]) expect(() => batchLimit(value)).toThrow('maxBatchOperations must be a whole number of 1 or more')
  })
})
