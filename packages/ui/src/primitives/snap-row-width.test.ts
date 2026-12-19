import { describe, expect, it } from 'vitest'
import { snapItemSize, snapItemWidth } from './snap-row-width'

describe('snapItemWidth', () => {
  it('takes the gaps off, so a share of a third fits three items and two gaps', () => {
    expect(snapItemWidth(1 / 2)).toBe('calc((100% + 0.75rem) * 0.5 - 0.75rem)')
    expect(snapItemWidth(1)).toBe('calc((100% + 0.75rem) * 1 - 0.75rem)')
    expect(snapItemWidth(1 / 2, 24)).toBe('calc((100% + 1.5rem) * 0.5 - 1.5rem)')
  })

  it('refuses a share no row has', () => {
    expect(() => snapItemWidth(0)).toThrow('above 0 and at most 1, not 0')
    expect(() => snapItemWidth(1.5)).toThrow('not 1.5')
  })
})

describe('snapItemSize', () => {
  it('is a fixed card width without a share, never wider than the row', () => {
    expect(snapItemSize(undefined)).toEqual({ width: 'min(16rem, 100%)', minWidth: '0px' })
    expect(snapItemSize(undefined, { width: 320, minWidth: 192, gap: 12 })).toEqual({ width: 'min(20rem, 100%)', minWidth: '0px' })
  })

  it('is the share of the row with one, never narrower than 12rem or the row', () => {
    expect(snapItemSize(2 / 3)).toEqual({ width: snapItemWidth(2 / 3), minWidth: 'min(100%, 12rem)' })
    expect(snapItemSize(1 / 4, { width: 256, minWidth: 160, gap: 0 })).toEqual({ width: snapItemWidth(1 / 4, 0), minWidth: 'min(100%, 10rem)' })
  })
})
