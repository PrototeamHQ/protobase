import { blockSpecs } from './block-specs'
import type { LayoutNode } from './node'
import { scopeValue, type ValueScope } from './scope-values'
import { isTextLines, lineOf } from './text-lines'

// Each text a block shows may be lines, `[{ when, text }, …]`, of which it shows the first whose `when` holds, as the
// scope's state design has every text prop follow state: a button's label, a card's title, a list's empty line

const shownNames = new Map<string, string[]>()

/** The props of a block of `type` that are text it shows, which may be lines. */
export const shownProps = (type: string): string[] => {
  const known = shownNames.get(type)
  if (known) return known
  const names = Object.entries(blockSpecs[type]?.props ?? {}).flatMap(([name, spec]) => (spec.kind === 'shown' || spec.kind === 'shownOrNone' ? [name] : []))
  shownNames.set(type, names)
  return names
}

/** The element with each of its shown texts that is lines as the one line that holds where it draws, `''` for none. */
export const withShownLines = (node: LayoutNode, scope: ValueScope): LayoutNode => {
  if (node.custom) return node
  const lined = shownProps(node.type).filter((name) => Array.isArray(node.props[name]) && isTextLines(node.props[name]))
  if (lined.length === 0) return node
  const props = { ...node.props }
  for (const name of lined) props[name] = lineOf(props[name] as never, (path) => scopeValue(scope, path)) ?? ''
  return { ...node, props }
}
