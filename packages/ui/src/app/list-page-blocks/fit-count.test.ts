import { describe, expect, it } from 'vitest'
import { fitCount } from './fit-count'

const row = { button: 44, gap: 8 }

describe('fitCount', () => {
  it('shows every button that fits exactly', () => {
    expect(fitCount({ ...row, width: 148, count: 3 })).toBe(3)
  })

  it('gives the last place to the menu when one does not fit', () => {
    expect(fitCount({ ...row, width: 147, count: 3 })).toBe(1)
    expect(fitCount({ ...row, width: 148, count: 4 })).toBe(2)
  })

  it('leaves only the menu where there is room for one button or none', () => {
    expect(fitCount({ ...row, width: 44, count: 2 })).toBe(0)
    expect(fitCount({ ...row, width: 0, count: 2 })).toBe(0)
  })
})
