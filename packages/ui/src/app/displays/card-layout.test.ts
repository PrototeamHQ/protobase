import { describe, expect, it } from 'vitest'
import { anchoredTop, cardColumns, cardGridOf, cardGridStyle, drawnCardGrid, cardPlace, cardWidth, placeRow, recordRange } from './card-layout'

describe('card layout', () => {
  it('fits as many 15rem cards with their gaps as the width holds, at least one', () => {
    const grid = cardGridOf({})
    expect(cardColumns(0, grid)).toBe(1)
    expect(cardColumns(239, grid)).toBe(1)
    expect(cardColumns(491, grid)).toBe(1)
    expect(cardColumns(492, grid)).toBe(2)
    expect(cardColumns(995, grid)).toBe(3)
    expect(cardColumns(996, grid)).toBe(4)
    expect(cardWidth(996, 4, grid.gap)).toBe(240)
  })

  it("fits cards of a display's own least width and gap", () => {
    const grid = cardGridOf({ minWidth: 320, gap: 24 })
    expect(grid).toEqual({ minWidth: 320, gap: 24 })
    expect(cardColumns(663, grid)).toBe(1)
    expect(cardColumns(664, grid)).toBe(2)
    expect(cardWidth(664, 2, grid.gap)).toBe(320)
    expect(cardColumns(1000, cardGridOf({ gap: 0 }))).toBe(4)
  })

  it('measures the grid as drawn at a larger root text size', () => {
    expect(drawnCardGrid(cardGridOf({ minWidth: 320, gap: 24 }), 32)).toEqual({ minWidth: 640, gap: 48 })
    expect(drawnCardGrid(cardGridOf({}), 16)).toEqual({ minWidth: 240, gap: 12 })
  })

  it('draws the grid in rem', () => {
    expect(cardGridStyle(cardGridOf({}))).toEqual({ gridTemplateColumns: 'repeat(auto-fill, minmax(15rem, 1fr))', gap: '0.75rem' })
    expect(cardGridStyle(cardGridOf({ minWidth: 320, gap: 0 }))).toEqual({ gridTemplateColumns: 'repeat(auto-fill, minmax(20rem, 1fr))', gap: '0rem' })
  })

  it('turns card rows into the records they hold, the last row cut at the total', () => {
    expect(recordRange(0, 2, 4, 100)).toEqual({ start: 0, end: 11 })
    expect(recordRange(24, 26, 4, 101)).toEqual({ start: 96, end: 100 })
    expect(recordRange(0, 0, 4, 0)).toEqual({ start: 0, end: 0 })
  })

  it('keeps the first record of the top row in view when the columns change', () => {
    // Row 10 of 4 columns starts at record 40, which is in row 13 of 3 columns
    expect(anchoredTop(10 * 300 + 120, { columns: 4, rowHeight: 300 }, { columns: 3, rowHeight: 350 })).toBe(13 * 350)
    expect(anchoredTop(10 * 300, { columns: 4, rowHeight: 300 }, { columns: 5, rowHeight: 300 })).toBe(8 * 300)
  })

  it('keeps the place within the row when only the row height changes', () => {
    expect(anchoredTop(10.5 * 300, { columns: 4, rowHeight: 300 }, { columns: 4, rowHeight: 320 })).toBe(10.5 * 320)
  })

  it('remembers the first record of the top row and how far into it, and comes back to that row', () => {
    expect(cardPlace(175.25 * 200, { columns: 4, rowHeight: 200 })).toBe(700.25)
    expect(placeRow(700.25, 4)).toBe(175.25)
    expect(cardPlace(0, { columns: 4, rowHeight: 200 })).toBe(0)
  })

  it('comes back to the row holding the remembered record when the columns changed', () => {
    expect(placeRow(700.5, 3)).toBe(233.5)
    expect(placeRow(0, 3)).toBe(0)
  })
})
