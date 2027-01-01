import { createContext, useContext } from 'react'
import type { LayoutNode } from '@protobase/layout'

/** The picture around a `Pin`, and its pins that show now. */
export type Overlay = {
  src: string
  /** Whether what the pins hold sits on the picture, rather than behind a number. */
  inline: boolean
  /** The pins that show, in the order they are written. */
  pins: readonly LayoutNode[]
  /** The pin whose content is open over the page. */
  open?: LayoutNode
  setOpen: (pin: LayoutNode | undefined) => void
  /** Counts a pin in while it shows; returns how to stop. */
  show: (pin: LayoutNode) => () => void
}

export const OverlayContext = createContext<Overlay | undefined>(undefined)

export const useOverlay = () => useContext(OverlayContext)
