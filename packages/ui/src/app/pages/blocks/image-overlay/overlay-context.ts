import { createContext, useContext } from 'react'
import type { PinProps } from '@protobase/layout'

/**
 * The picture around a `Pin`, and its pins that show now, each by an id of its own: the element it draws is another
 * than the one in the tree once its texts are translated.
 */
export type Overlay = {
  src: string
  /** Where what the pins hold shows: on the picture, each behind a number on it, or one under another without it. */
  place: 'picture' | 'numbers' | 'stacked'
  /** The pins that show, in the order they are written. */
  pins: readonly string[]
  /** The pin whose content is open over the page. */
  open?: string
  setOpen: (pin: string | undefined) => void
  /** Counts a pin in while it shows; returns how to stop. */
  show: (pin: string, spot: Pick<PinProps, 'x' | 'y'>) => () => void
}

export const OverlayContext = createContext<Overlay | undefined>(undefined)

export const useOverlay = () => useContext(OverlayContext)
