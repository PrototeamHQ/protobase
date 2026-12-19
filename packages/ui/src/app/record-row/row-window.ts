import type { CardGridModel } from '@protobase/schema'
import { snapRem, snapSpacing, type SnapSpacing } from '../../primitives/snap-row-width'

/** How wide a card of a record row is and the gap after it, in pixels, as its `SnapRow` spaces it. */
export type RowCards = Pick<SnapSpacing, 'width' | 'gap'>

/** A row's cards' width and gap: the block's own `minWidth` and `gap`, else the cards display's, else 256px and 12px. */
export const rowCardsOf = (own: CardGridModel, display: CardGridModel): RowCards => ({
  width: own.minWidth ?? display.minWidth ?? snapSpacing.width,
  gap: own.gap ?? display.gap ?? snapSpacing.gap,
})

/** How many cards beyond each edge of the view are drawn, so a short scroll shows cards already there. */
const overscan = 3

/**
 * The cards of a row of `total` to draw when it is scrolled `scrollLeft` into a view `width` wide: from `start` up to
 * `end` (not included), the ones in view and `overscan` more on each side, none past either end. A card is `cards.width`
 * wide, or the view's width when that is narrower, as a `SnapRow` sizes it: both as drawn (`drawnRowCards`), in pixels.
 */
export const rowWindow = (scrollLeft: number, width: number, total: number, cards: RowCards = snapSpacing) => {
  const step = Math.max(1, Math.min(cards.width, width)) + cards.gap
  const first = Math.floor(Math.max(0, scrollLeft) / step)
  const last = Math.ceil((Math.max(0, scrollLeft) + width) / step)
  return { start: Math.max(0, first - overscan), end: Math.min(total, last + overscan) }
}

/** How many cards beyond the drawn ones keep a place of their own, which a swipe snaps to before it is drawn. */
const placesAround = 50

/**
 * The cards of a row of `total` that have a place of their own while `start` up to `end` are drawn: those and
 * `placesAround` more on each side. The rest stand together in one spacer at each end (`rowSpan`), so a row of a hundred
 * thousand records draws a few hundred elements, not one for each.
 */
export const rowPlaces = (start: number, end: number, total: number) => ({ from: Math.max(0, start - placesAround), to: Math.min(total, end + placesAround) })

/** The width of `count` cards of a row and the gaps between them, as a `SnapRow` sizes its cards, for a spacer that stands in for them. */
export const rowSpan = (count: number, cards: RowCards = snapSpacing) => `calc(${count} * (min(${snapRem(cards.width)}, 100%) + ${snapRem(cards.gap)}) - ${snapRem(cards.gap)})`

/** A row's cards as the page draws them: a `SnapRow` gives their sizes in rem, so they grow with the root text size of `rootSize` pixels. */
export const drawnRowCards = ({ width, gap }: RowCards, rootSize: number): RowCards => ({ width: (width * rootSize) / 16, gap: (gap * rootSize) / 16 })
