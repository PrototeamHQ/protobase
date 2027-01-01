import { createContext, useContext } from 'react'

/**
 * The picture around a `Pin`, and its pins that show now, each by an id of its own: the element it draws is another
 * than the one in the tree once its texts are translated.
 */
export type Overlay = {
  src: string
  /** Where what the pins hold shows: on the picture, each behind a number on it, or one under another without it. */
  place: 'picture' | 'numbers' | 'stacked'
  /** The pins with a number on the picture, in the order they are written. */
  pins: readonly string[]
  /** The pin whose content is open over the page. */
  open?: string
  setOpen: (pin: string | undefined) => void
  /** Counts the numbers on the picture again, as one of them came or went. */
  recount: () => void
}

export const OverlayContext = createContext<Overlay | undefined>(undefined)

export const useOverlay = () => useContext(OverlayContext)
