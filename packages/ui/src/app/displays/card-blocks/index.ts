import { CardAmountBlock } from './card-amount'
import { CardCodeBlock } from './card-code'
import { CardDotsBlock } from './card-dots'
import { CardFavoriteBlock } from './card-favorite'
import { CardFlagsBlock } from './card-flags'
import { CardFooterBlock } from './card-footer'
import { CardMetaBlock } from './card-meta'
import { CardPictureBlock } from './card-picture'
import { CardSubtitleBlock } from './card-subtitle'
import { CardTitleBlock } from './card-title'

/** The card blocks by their type, which draw in the card around them. */
export const cardBlocks = {
  CardTitle: CardTitleBlock,
  CardSubtitle: CardSubtitleBlock,
  CardAmount: CardAmountBlock,
  CardCode: CardCodeBlock,
  CardMeta: CardMetaBlock,
  CardFlags: CardFlagsBlock,
  CardFooter: CardFooterBlock,
  CardPicture: CardPictureBlock,
  CardFavorite: CardFavoriteBlock,
  CardDots: CardDotsBlock,
}

/** The card blocks that put their classes on an element of their own. */
export const cardBlocksWithClasses = ['CardTitle', 'CardSubtitle', 'CardAmount', 'CardMeta', 'CardFlags', 'CardFooter']
