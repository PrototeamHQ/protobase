import { CardDotsRoom } from '../../related-dots/card-dots'
import { inCard, type InCardProps } from './in-card'

const CardDots = ({ card }: InCardProps) => (card.dots.length > 0 ? <CardDotsRoom dots={card.dots} /> : null)

/** The room the lines of the card's dots take at its foot; the card draws the dots over it, with their hover cards. */
export const CardDotsBlock = inCard(CardDots)
