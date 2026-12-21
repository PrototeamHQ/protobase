import { inCard, type InCardProps } from './in-card'

// The card draws the heart over its top right corner, where its title leaves it room
const CardFavorite = (_: InCardProps) => null

/** The card's favourite heart: placed in a card's tree, the card draws it in its top right corner. */
export const CardFavoriteBlock = inCard(CardFavorite)
