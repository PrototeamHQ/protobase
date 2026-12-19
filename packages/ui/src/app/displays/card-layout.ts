import type { CSSProperties } from 'react'
import type { CardGridModel } from '@protobase/schema'

/** How a grid of cards is spaced, in pixels: the narrowest a card gets before a row holds one card fewer, and the gap between cards, across and down. */
export type CardGrid = { minWidth: number; gap: number }

/** A cards display's grid, its defaults filled in: cards of at least 240px (15rem) with gaps of 12px. */
export const cardGridOf = ({ minWidth, gap }: CardGridModel): CardGrid => ({ minWidth: minWidth ?? 240, gap: gap ?? 12 })

const rem = (pixels: number) => `${pixels / 16}rem`

/** A grid's sizes as the page draws them: `cardGridStyle` gives them in rem, so they grow with the root text size of `rootSize` pixels. */
export const drawnCardGrid = ({ minWidth, gap }: CardGrid, rootSize: number): CardGrid => ({ minWidth: (minWidth * rootSize) / 16, gap: (gap * rootSize) / 16 })

/** The grid's CSS, `repeat(auto-fill, minmax(<minWidth>, 1fr))` with its gap, in rem so it grows with the root size. */
export const cardGridStyle = ({ minWidth, gap }: CardGrid): CSSProperties => ({ gridTemplateColumns: `repeat(auto-fill, minmax(${rem(minWidth)}, 1fr))`, gap: rem(gap) })

/** How many cards fit across `width`, as `cardGridStyle` places them. */
export const cardColumns = (width: number, { minWidth, gap }: CardGrid) => Math.max(1, Math.floor((width + gap) / (minWidth + gap)))

export const cardWidth = (width: number, columns: number, gap: number) => Math.max(0, (width - (columns - 1) * gap) / columns)

/** The records the card rows `first` to `last` hold, as a first and last record index. */
export const recordRange = (first: number, last: number, columns: number, total: number) => ({
  start: first * columns,
  end: Math.max(0, Math.min(total, (last + 1) * columns) - 1),
})

export type CardLayout = { columns: number; rowHeight: number }

/**
 * The scroll offset after a layout change that keeps the same records in view: the same place in the same row when
 * only the row height changed, else the row now holding the first record of the row that was at the top.
 */
export const anchoredTop = (top: number, before: CardLayout, after: CardLayout) => {
  const row = top / before.rowHeight
  if (before.columns === after.columns) return row * after.rowHeight
  return Math.floor((Math.floor(row) * before.columns) / after.columns) * after.rowHeight
}

/**
 * Where the cards are at the offset `top`, as a list remembers it: the first record of the row at the top, plus how far
 * into that row as a fraction of its height, so it comes back to the same records whatever the columns then.
 */
export const cardPlace = (top: number, layout: CardLayout) => {
  const row = top / layout.rowHeight
  return Math.floor(row) * layout.columns + (row % 1)
}

/** The row, with how far into it, that a place `cardPlace` gave falls in with `columns` cards a row. */
export const placeRow = (place: number, columns: number) => Math.floor(Math.floor(place) / columns) + (place % 1)
