import { describe, expect, it } from 'vitest'
import { drawnRowCards, rowCardsOf, rowPlaces, rowSpan, rowWindow } from './row-window'

describe('rowWindow', () => {
  it('draws the cards in view and three more on each side', () => {
    // Cards step 268px: a view 600px wide at the start shows cards 0 to 2
    expect(rowWindow(0, 600, 100)).toEqual({ start: 0, end: 6 })
    // Scrolled 2680px, card 10 is first in view, and part of card 12 is the last
    expect(rowWindow(2680, 600, 100)).toEqual({ start: 7, end: 16 })
  })

  it('steps by the view in a view narrower than a card, where each card is as wide as the view', () => {
    // Cards 200px wide step 212px: scrolled 2120px, card 10 fills the view
    expect(rowWindow(2120, 200, 100)).toEqual({ start: 7, end: 14 })
  })

  it('steps by the width and gap the row gives its cards', () => {
    // Cards 300px wide with no gap step 300px: scrolled 3000px, card 10 is first in view and card 11 the last
    expect(rowWindow(3000, 600, 100, { width: 300, gap: 0 })).toEqual({ start: 7, end: 15 })
  })

  it('draws nothing past either end, and nothing of an empty row', () => {
    expect(rowWindow(26_000, 600, 100)).toEqual({ start: 94, end: 100 })
    expect(rowWindow(-40, 600, 4)).toEqual({ start: 0, end: 4 })
    expect(rowWindow(0, 600, 0)).toEqual({ start: 0, end: 0 })
  })
})

describe('rowPlaces', () => {
  it('gives a place of its own to the drawn cards and fifty more on each side, none past either end', () => {
    expect(rowPlaces(0, 6, 150_000)).toEqual({ from: 0, to: 56 })
    expect(rowPlaces(1000, 1009, 150_000)).toEqual({ from: 950, to: 1059 })
    expect(rowPlaces(149_994, 150_000, 150_000)).toEqual({ from: 149_944, to: 150_000 })
    expect(rowPlaces(0, 4, 4)).toEqual({ from: 0, to: 4 })
  })
})

describe('rowSpan', () => {
  it('is as wide as that many cards and the gaps between them', () => {
    expect(rowSpan(3)).toBe('calc(3 * (min(16rem, 100%) + 0.75rem) - 0.75rem)')
    expect(rowSpan(3, { width: 320, gap: 24 })).toBe('calc(3 * (min(20rem, 100%) + 1.5rem) - 1.5rem)')
  })
})

describe('drawnRowCards', () => {
  it('measures the cards as drawn at a larger root text size, so the window steps as they do', () => {
    const drawn = drawnRowCards({ width: 300, gap: 48 }, 32)
    expect(drawn).toEqual({ width: 600, gap: 96 })
    // Card 60 starts at 60 * 696px; the window draws it, not cards past it
    expect(rowWindow(60 * 696, 600, 100, drawn)).toEqual({ start: 57, end: 64 })
  })
})

describe('rowCardsOf', () => {
  it("takes the block's width and gap, else the display's, else 256px and 12px", () => {
    expect(rowCardsOf({}, {})).toEqual({ width: 256, gap: 12 })
    expect(rowCardsOf({}, { minWidth: 300, gap: 0 })).toEqual({ width: 300, gap: 0 })
    expect(rowCardsOf({ minWidth: 200, gap: 24 }, { minWidth: 300, gap: 0 })).toEqual({ width: 200, gap: 24 })
  })
})
