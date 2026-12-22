import type { ReaderValues } from '@protobase/schema'
import { evaluateCondition, parseCondition } from '../condition'
import { isReaderPath, readerConditionValues } from '../condition-reader'
import type { LayoutNode } from '../node'
import { blocks, escapeMarkdown } from './markdown'
import { recordValue } from './record-value'
import { childrenText, type TextContext, type TextForm } from './text-form'

// Text forms of the blocks that choose what is drawn, SolidJS's `Show` and `Switch`/`Match`: only the branch drawn
// reads. With the record and the reader a condition names, it is evaluated; without them nothing says whether it holds,
// so each reads as holding: a `Show` reads as its children, a `Switch` as its first `Match`.

const holds = (node: LayoutNode, record: Record<string, unknown> | undefined, reader: ReaderValues | undefined) => {
  const when = String(node.props.when)
  const condition = parseCondition(when)
  if (!condition.ok) throw new Error(`<${node.type} when="${when}">: ${condition.message}`)
  const readerPaths = condition.paths.filter(isReaderPath)
  const recordPaths = condition.paths.filter((path) => !isReaderPath(path))
  if ((!record && (recordPaths.length > 0 || readerPaths.length === 0)) || (readerPaths.length > 0 && !reader)) return true
  const values = { ...(record && Object.fromEntries(recordPaths.map((path) => [path, recordValue(record, path)]))), ...readerConditionValues(reader) }
  return evaluateCondition(condition, values)
}

// A fallback is text or elements; elements were rendered into the slot of the same name
const fallbackText = ({ node, slots }: TextContext) => (typeof node.props.fallback === 'string' ? escapeMarkdown(node.props.fallback) : blocks(slots.fallback ?? []))

const Show: TextForm = (context) => (holds(context.node, context.options.record, context.options.reader) ? childrenText(context) : fallbackText(context))

// Its children are its `Match`es only, each one part of `children`, in order
const Switch: TextForm = (context) => {
  const matches = context.node.children.filter((child): child is LayoutNode => typeof child !== 'string')
  const drawn = matches.findIndex((match) => holds(match, context.options.record, context.options.reader))
  return drawn === -1 ? fallbackText(context) : (context.children[drawn] ?? '')
}

export const conditionForms: Record<string, TextForm> = { Show, Switch }
