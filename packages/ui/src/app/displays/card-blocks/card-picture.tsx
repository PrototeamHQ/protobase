import { inCard, type InCardProps } from './in-card'

const CardPicture = ({ card }: InCardProps) => <>{card.picture}</>

/** The card's picture across its top, with its photos' arrows; nothing on a card whose display names no picture. */
export const CardPictureBlock = inCard(CardPicture)
