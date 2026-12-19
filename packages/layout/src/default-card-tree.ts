import type { ListDisplayModel } from '@protobase/schema'
import { Column } from './elements'
import { CardAmount, CardCode, CardDots, CardFavorite, CardFlags, CardFooter, CardMeta, CardPicture, CardSubtitle, CardTitle } from './card-blocks'
import type { LayoutNode } from './node'

type CardsDisplay = Extract<ListDisplayModel, { kind: 'cards' }>

/** What a card shows by its slots: a cards display's, or a board's, with the title field it falls back to resolved. */
export type CardSlots = Pick<CardsDisplay, 'image' | 'subtitle' | 'amount' | 'badge' | 'code' | 'meta' | 'footer' | 'flags' | 'dots' | 'photos' | 'favorite'> & { title: string }

const nonEmpty = (names: string[] | undefined): names is string[] => names !== undefined && names.length > 0

/**
 * The card a display's slots describe, as a tree of card blocks in a `Column`, which stands for the card itself: its
 * picture, the title with the badge beside it, the favourite heart, the subtitle, the amount, the code, the meta fields, the flags, the footer and the dots,
 * each only when the display names it. It is the built-in card: the server serves it in `/meta` for a display without a
 * tree of its own, and an app starts from it to write one.
 */
export const defaultCardTree = (slots: CardSlots): LayoutNode => {
  const { image, title, subtitle, amount, badge, code, meta, footer, flags, dots, photos, favorite } = slots
  return Column({
    children: [
      (image !== undefined || photos !== undefined) && CardPicture({}),
      CardTitle({ source: title, ...(badge !== undefined && { badge }) }),
      favorite !== undefined && CardFavorite({}),
      subtitle !== undefined && CardSubtitle({ source: subtitle }),
      nonEmpty(amount) && CardAmount({ sources: amount }),
      code !== undefined && CardCode({ source: code }),
      nonEmpty(meta) && CardMeta({ sources: meta }),
      nonEmpty(flags) && CardFlags({ sources: flags }),
      // The footer goes to the card's foot when no meta fields are there before it
      nonEmpty(footer) && CardFooter({ sources: footer, ...(!nonEmpty(meta) && { className: 'mt-auto' }) }),
      nonEmpty(dots) && CardDots({}),
    ],
  })
}
