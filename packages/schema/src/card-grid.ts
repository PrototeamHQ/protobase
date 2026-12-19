/** How cards are spaced, both in whole pixels. */
export type CardGridModel = {
  /** The narrowest a card gets in a grid before a row holds one card fewer, or how wide each card of a row is. */
  minWidth?: number
  /** The space between cards, across and down. */
  gap?: number
}

/** The least and most a card's `minWidth` may be, in pixels. */
export const cardMinWidthRange = { min: 120, max: 640 } as const

/** The least and most the `gap` between cards may be, in pixels. */
export const cardGapRange = { min: 0, max: 48 } as const

const inRange = (value: number, range: { min: number; max: number }) => Number.isInteger(value) && value >= range.min && value <= range.max

/** What is wrong with a card grid's `minWidth` and `gap`: each a whole number of pixels within its range. */
export const cardGridErrors = ({ minWidth, gap }: CardGridModel): string[] => [
  ...(minWidth === undefined || inRange(minWidth, cardMinWidthRange) ? [] : [`minWidth ${minWidth} is not a whole number of pixels from ${cardMinWidthRange.min} to ${cardMinWidthRange.max}`]),
  ...(gap === undefined || inRange(gap, cardGapRange) ? [] : [`gap ${gap} is not a whole number of pixels from ${cardGapRange.min} to ${cardGapRange.max}`]),
]
