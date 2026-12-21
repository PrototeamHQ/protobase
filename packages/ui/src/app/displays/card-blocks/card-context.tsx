import { createContext, useContext, type ReactNode } from 'react'
import type { ListDisplayModel, ResourceModel, ViewModel } from '@protobase/schema'
import type { CardDotsLine } from '../../related-dots/card-dots-lines'
import type { ListDisplayRow } from '../list-displays'

/** The card a card block draws in: its record's row, its display, and what the card drew for it beside its tree. */
export type CardContextValue = {
  model: ResourceModel
  view: ViewModel | undefined
  display: Extract<ListDisplayModel, { kind: 'cards' }>
  row: ListDisplayRow
  /** The picture across the card's top, its photos' arrows included; none on a card without a picture. */
  picture?: ReactNode
  /** The lines of dots of the related columns the display names, which the card draws over the room `CardDots` keeps. */
  dots: CardDotsLine[]
  /** Whether the card draws its favourite heart in its top right corner, where the title leaves it room. */
  favorite: boolean
  /** Whether the title is the card's link; not where the card has a link of its own, as around a component's content. */
  linkedTitle: boolean
  /** Tells the card a block of `type` draws for its record, until the cleanup it answers runs. */
  drawn?: (type: string) => () => void
}

const CardContext = createContext<CardContextValue | undefined>(undefined)

/** Puts a card around the card blocks of its tree. */
export const CardScope = CardContext.Provider

/** The card around a card block; none outside a card, where a card block draws nothing. */
export const useCard = () => useContext(CardContext)
