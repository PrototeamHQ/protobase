import { createContext, useContext } from 'react'

/** The picture around a `Pin`, and its pins, each by an id of its own. */
export type Overlay = {
  src: string
  /** Where what the pins hold shows: on the picture, each behind a number on it, or one under another without it. */
  place: 'picture' | 'numbers' | 'stacked'
  /** The pins drawn on the picture, in the order they are written. */
  pins: readonly string[]
  /** How far down each pin moves from its spot, in CSS pixels, so none covers another. */
  moves: ReadonlyMap<string, number>
  /** The pin whose content is open over the page. */
  open?: string
  setOpen: (pin: string | undefined) => void
  /** Takes in what a pin draws on the picture while it is there; returns how to let it go. */
  seat: (pin: string, element: HTMLElement) => () => void
}

export const OverlayContext = createContext<Overlay | undefined>(undefined)

export const useOverlay = () => useContext(OverlayContext)
