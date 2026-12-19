/**
 * How a `SnapRow` sizes its items, in pixels: `width` without a share, the least width `minWidth` with one, and the
 * `gap` between items.
 */
export type SnapSpacing = { width: number; minWidth: number; gap: number }

/** 256px items without a share, 12rem at least with one, and Tailwind's `gap-3` between them. */
export const snapSpacing: SnapSpacing = { width: 256, minWidth: 192, gap: 12 }

/** A length in pixels as rem, so it grows with the root size. */
export const snapRem = (pixels: number) => `${pixels / 16}rem`

/**
 * How wide an item of a row is at `share` of the row's width, the gaps of `gap` pixels taken off so that `1 / share`
 * items fill it exactly: a third leaves room for three items and the two gaps between them.
 */
export const snapItemWidth = (share: number, gap = snapSpacing.gap) => {
  if (!(share > 0 && share <= 1)) throw new Error(`An item's share of a row is above 0 and at most 1, not ${share}`)
  return `calc((100% + ${snapRem(gap)}) * ${share} - ${snapRem(gap)})`
}

/**
 * The width and least width of an item of a `SnapRow`: at `share` of the row, but never narrower than `minWidth` or
 * the row, so narrow shares stay readable on a phone; without one `width`, but never wider than the row, so a very
 * narrow phone does not cut a card off.
 */
export const snapItemSize = (share: number | undefined, { width, minWidth, gap }: SnapSpacing = snapSpacing) =>
  share === undefined ? { width: `min(${snapRem(width)}, 100%)`, minWidth: '0px' } : { width: snapItemWidth(share, gap), minWidth: `min(100%, ${snapRem(minWidth)})` }
