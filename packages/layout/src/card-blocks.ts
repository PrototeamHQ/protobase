import type { Styled } from './block-props'
import { defineBlock } from './create-node'
import type { LayoutNode } from './node'

// The blocks of a card's tree that draw what the built-in card draws, in the card around them: its link, its picture,
// its favourite button and its dots, and its fields as its slots show them. The default card tree is made of them, and
// a card tree of one's own places them where it wants them. They draw nothing outside a card.

/** A field of the card's record, as one slot of the built-in card shows it. */
export type CardFieldProps = { source: string }

/** The card's title line: its title, and a field drawn as a badge beside it. */
export type CardTitleProps = { source: string; badge?: string }

/** Fields of the card's record, as one slot of the built-in card shows them. */
export type CardFieldsProps = { sources: string[] }

/** The blocks that draw a field of the card's record, by the prop that names it. */
const oneField = ['CardTitle', 'CardSubtitle', 'CardCode'] as const

/** The blocks that draw several fields of the card's record. */
const manyFields = ['CardAmount', 'CardMeta', 'CardFlags', 'CardFooter'] as const

/** The blocks that draw what the card's display declares besides its fields: `image` and `photos`, `favorite`, `dots`. */
const ofTheDisplay = ['CardPicture', 'CardFavorite', 'CardDots'] as const

/** Every block that draws only in a card. */
export const cardBlockTypes: ReadonlySet<string> = new Set([...oneField, ...manyFields, ...ofTheDisplay])

const oneFieldTypes: ReadonlySet<string> = new Set(oneField)
const manyFieldTypes: ReadonlySet<string> = new Set(manyFields)

/** The record's fields a card block draws: its `source`, a title's `badge` too, or its `sources`. */
export const cardBlockFields = (node: LayoutNode): string[] => {
  if (node.custom) return []
  if (node.type === 'CardTitle') return [node.props.source, node.props.badge].filter((name): name is string => typeof name === 'string')
  if (oneFieldTypes.has(node.type)) return typeof node.props.source === 'string' ? [node.props.source] : []
  if (manyFieldTypes.has(node.type)) return Array.isArray(node.props.sources) ? node.props.sources.filter((name): name is string => typeof name === 'string') : []
  return []
}

/** Whether a card block names its fields as `sources`, a list a caller's view narrows, rather than one `source`. */
export const namesManyFields = (node: LayoutNode) => !node.custom && manyFieldTypes.has(node.type)

const block = <P>(name: string) => defineBlock<P & Styled>(name, false)

/**
 * The card's title line: the title, the card's one link to its record, stretched over the whole card, and `badge`, a
 * field drawn as a badge with its value labels and colours at the line's end, leaving room for the favourite heart.
 */
export const CardTitle = block<CardTitleProps>('CardTitle')
/** The line under the title: rendered Markdown, a text's first three lines, or one line. */
export const CardSubtitle = block<CardFieldProps>('CardSubtitle')
/** The first of `sources` with a value, in bold, its suffix such as ` /month` not. */
export const CardAmount = block<CardFieldsProps>('CardAmount')
/** A field's value in full as a block of monospaced text that wraps, when it has a value. */
export const CardCode = block<CardFieldProps>('CardCode')
/** Small fields with a value, each after its view's icon, at the card's foot. */
export const CardMeta = block<CardFieldsProps>('CardMeta')
/** Boolean fields shown as small badges of their labels when true. */
export const CardFlags = block<CardFieldsProps>('CardFlags')
/** A line of the fields with a value, joined by bullets. */
export const CardFooter = block<CardFieldsProps>('CardFooter')
/** The card's `image` across its top, stepping through its `photos` when the display names them. */
export const CardPicture = block<Record<string, never>>('CardPicture')
/** The display's `favorite` heart in the card's top right corner, beside the title of a card without a picture. */
export const CardFavorite = block<Record<string, never>>('CardFavorite')
/** A line of dots for each related column the display's `dots` names. */
export const CardDots = block<Record<string, never>>('CardDots')
