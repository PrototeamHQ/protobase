import { cardBlockFields } from '../card-blocks'
import { blocks, escapeMarkdown, fenced, labelled, strong, valueText } from './markdown'
import { recordValue } from './record-value'
import type { TextForm, TextOptions } from './text-form'

// Text forms of the blocks that draw a part of a card, in the card's record: its fields' values as the built-in card
// shows them, its title in bold, its code fenced. A picture, a favourite button and dots have no text.

const isEmpty = (value: unknown) => value === null || value === undefined || value === ''

// The fields of the block that have a value in the record, with each value as text
const filled = (names: string[], options: TextOptions) =>
  names.flatMap((name) => {
    const value = options.record ? recordValue(options.record, name) : undefined
    return isEmpty(value) ? [] : [{ name, text: valueText(value, options.fields?.[name]?.valueLabels) }]
  })

const label = (name: string, options: TextOptions) => escapeMarkdown(options.fields?.[name]?.label ?? name)

const one: TextForm = ({ node, options }) => filled(cardBlockFields(node), options)[0]?.text ?? ''

const CardTitle: TextForm = ({ node, options }) => {
  // Each read by itself, so an empty title leaves the badge a badge
  const [title] = filled([String(node.props.source)], options)
  const [badge] = typeof node.props.badge === 'string' ? filled([node.props.badge], options) : []
  return blocks([strong(title?.text ?? ''), badge?.text ?? ''])
}

const CardAmount: TextForm = one

// A text as it is stored, in a fence; another value as its text
const CardCode: TextForm = (context) => {
  const [name] = cardBlockFields(context.node)
  const value = name === undefined || !context.options.record ? undefined : recordValue(context.options.record, name)
  return typeof value === 'string' && value !== '' ? fenced(value) : one(context)
}

const CardMeta: TextForm = ({ node, options }) => filled(cardBlockFields(node), options).map(({ name, text }) => labelled(label(name, options), text)).join(' · ')

const CardFlags: TextForm = ({ node, options }) => cardBlockFields(node).filter((name) => options.record && recordValue(options.record, name) === true).map((name) => label(name, options)).join(', ')

const CardFooter: TextForm = ({ node, options }) => filled(cardBlockFields(node), options).map(({ text }) => text).join(' • ')

const none: TextForm = () => ''

export const cardForms: Record<string, TextForm> = {
  CardTitle,
  CardSubtitle: one,
  CardAmount,
  CardCode,
  CardMeta,
  CardFlags,
  CardFooter,
  CardPicture: none,
  CardFavorite: none,
  CardDots: none,
}
