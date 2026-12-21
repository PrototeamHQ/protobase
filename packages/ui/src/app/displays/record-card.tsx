import { useCallback, useLayoutEffect, useState, type ReactNode } from 'react'
import { defaultCardTree } from '@protobase/layout'
import type { KeyValue, ListDisplayModel, ResourceModel, ViewModel } from '@protobase/schema'
import { recordKey } from '../../live/model-helpers'
import { Badge } from '../../primitives/badge'
import { AppLink } from '../use-app-address'
import { useSeedRecord } from '../record-preview'
import { CustomBoundary } from '../pages/custom-boundary'
import { FavoriteButton } from '../saved/favorite-button'
import { useProjectUi } from '../pages/project-ui'
import { CardDots } from '../related-dots/card-dots'
import { cardDotsLines } from '../related-dots/card-dots-lines'
import { useCardValues } from './card-blocks/card-values'
import { CardCarousel } from './card-carousel'
import { CardImage } from './card-image'
import { CardLink } from './card-link'
import { CardTreeContent, cardColumnClasses } from './card-tree-content'
import { cn } from '../../lib/cn'
import { cardFields, type ListDisplayRow } from './list-displays'
import { placesBlock, showsPicture, shownCardTree } from './shown-card-tree'

type RecordCardProps = {
  model: ResourceModel
  view: ViewModel | undefined
  display: Extract<ListDisplayModel, { kind: 'cards' }>
  row: ListDisplayRow
  /** Whether a swipe steps through the card's photos; off in a row that scrolls sideways, which the swipe scrolls instead. */
  swipe?: boolean
  /** A word marked in the card's top left corner, such as "New": over its picture, or above its title without one. */
  mark?: string
}

/**
 * A record's card of a cards display, one link to its page named by its title: what its tree draws in the record, the
 * display's own tree or the default tree of its slots (see `shownCardTree`), or with a `card` component what it draws
 * of the row, the default tree again when it is missing or throws. The card draws what its tree's `CardPicture`,
 * `CardFavorite` and `CardDots` place around the tree: the photos stepped through by swipe or arrows, the heart in its
 * top right corner and the dots' hover cards.
 */
export const RecordCard = ({ model, view, display, row, swipe = true, mark }: RecordCardProps) => {
  const { title, image } = cardFields(model, view, display)
  const values = useCardValues(model, view, row)
  const { components } = useProjectUi()
  const seedRecord = useSeedRecord(model)
  const Card = display.card === undefined ? undefined : components?.[display.card]
  // A component nobody registered leaves the card its default tree
  const { card: _component, ...withoutComponent } = display
  const tree = Card ? undefined : shownCardTree(model, view, withoutComponent)
  // A component's card shows the picture of its fallback, but never steps through photos
  const pictured = Card ? image !== undefined : showsPicture(display, tree)
  const photos = tree && pictured ? display.photos : undefined
  // What the card draws around its tree follows the blocks that draw for this record, a Show's hidden ones none
  const [drawnBlocks, setDrawnBlocks] = useState<Readonly<Record<string, number>>>({})
  const drawn = useCallback((type: string) => {
    setDrawnBlocks((counts) => ({ ...counts, [type]: (counts[type] ?? 0) + 1 }))
    return () => setDrawnBlocks((counts) => ({ ...counts, [type]: (counts[type] ?? 1) - 1 }))
  }, [])
  // Until it has drawn, as in a render to text, the blocks its tree places stand for those that draw; its own layout
  // effect runs after its blocks', so from then on it follows them
  const [mounted, setMounted] = useState(false)
  useLayoutEffect(() => setMounted(true), [])
  const draws = (type: string) => (mounted ? (drawnBlocks[type] ?? 0) > 0 : tree !== undefined && placesBlock(tree, type))
  const favorite = display.favorite && (Card || (tree && draws('CardFavorite'))) ? display.favorite : undefined
  const dots = tree && draws('CardDots') ? cardDotsLines(view, display, row) : []
  const cover = image === undefined ? undefined : row.record[image]
  // A tree's `CardTitle` is the card's link; without one, as a component's content, the link is named by the title unseen
  const link = tree && draws('CardTitle') ? undefined : (
    <CardLink model={model} row={row} className={Card ? 'absolute inset-0' : 'absolute inset-0 -z-10'} over={Card !== undefined}>
      <span className="sr-only">{values.shown(title)}</span>
    </CardLink>
  )
  const content = (picture: ReactNode) => {
    const card = { model, view, display, row, dots, favorite: favorite !== undefined, linkedTitle: !Card, drawn, ...(pictured && { picture }) }
    if (!Card) return <CardTreeContent tree={tree!} card={card} />
    const fallback = defaultCardTree({ ...display, title })
    return (
      <CustomBoundary name={display.card!} fallback={<CardTreeContent tree={fallback} card={card} />}>
        <Card row={row} />
      </CustomBoundary>
    )
  }
  // Isolated, so what sits beside the card in the document, such as the photo arrows and the heart, stays over its link.
  // A tree draws over the link, which takes every press but on the tree's own links and buttons
  const card = (picture: ReactNode) => (
    <div
      className={cn(
        'relative isolate flex h-full flex-col gap-1.5 rounded-lg border border-border bg-background p-3 hover:border-border-strong hover:bg-surface has-[[data-card-link]:focus-visible]:ring-2 has-[[data-card-link]:focus-visible]:ring-primary/30',
        tree && 'pointer-events-none [&_a]:pointer-events-auto [&_button]:pointer-events-auto',
        tree && cardColumnClasses(tree),
      )}
    >
      {mark && !pictured && (
        <Badge tone="blue" className="self-start">
          {mark}
        </Badge>
      )}
      {link}
      {content(picture)}
    </div>
  )
  return (
    <div className={photos ? 'group/card relative h-full' : favorite || mark || dots.length > 0 ? 'relative h-full' : 'h-full'}>
      {photos ? (
        // A card drawn for another record, as the map's chosen card is, starts again at that record's first photo
        <CardCarousel key={row.key} photos={row.photos ?? []} cover={cover} swipe={swipe} controls={draws('CardPicture')}>
          {(picture) =>
            card(
              // The photos sit over the card's link, so a swipe moves them; a tap opens the record through a link of their
              // own, which a screen reader skips as the card's says the same
              <AppLink to={{ kind: 'record', resource: model.name, key: row.key }} onClick={() => seedRecord(row.record)} tabIndex={-1} aria-hidden className="relative z-[1] block">
                {picture}
              </AppLink>,
            )
          }
        </CardCarousel>
      ) : (
        card(<CardImage value={cover} />)
      )}
      {mark && pictured && (
        <Badge tone="blue" className="pointer-events-none absolute top-2 left-2 shadow-sm">
          {mark}
        </Badge>
      )}
      {dots.length > 0 && <CardDots dots={dots} Card={RecordCard} />}
      {favorite && <FavoriteButton favorite={favorite} recordKey={row.key} target={recordKey(model, row.record) as KeyValue} className={pictured ? undefined : 'right-1.5 top-1.5'} />}
    </div>
  )
}
