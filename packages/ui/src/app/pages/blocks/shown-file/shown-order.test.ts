import { describe, expect, it } from 'vitest'
import { followingIndex, shownIndex } from './shown-order'

const rows = [{ verdict: 'approved' }, { verdict: null }, { verdict: 'changes_requested' }, { verdict: null }]
const keys = ['1', '2', '3', '4']

describe('the shown record', () => {
  it('is the one the address names, else the first still to do, else the first', () => {
    expect(shownIndex(keys, rows, '3', 'isNull(verdict)')).toBe(2)
    expect(shownIndex(keys, rows, '9', 'isNull(verdict)')).toBe(1)
    expect(shownIndex(keys, rows, undefined, undefined)).toBe(0)
    expect(shownIndex(keys, rows.map(() => ({ verdict: 'approved' })), undefined, 'isNull(verdict)')).toBe(0)
  })

  it('moves on to the next one still to do after it, wrapping, and nowhere when none other is', () => {
    expect(followingIndex(rows, 1, 'isNull(verdict)')).toBe(3)
    expect(followingIndex(rows, 3, 'isNull(verdict)')).toBe(1)
    expect(followingIndex([{ verdict: null }, { verdict: 'approved' }], 0, 'isNull(verdict)')).toBeUndefined()
  })
})
