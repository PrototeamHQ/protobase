import { walkTree } from './walk'
import type { LayoutNode } from './node'
import shellClassList from './shell-classes.json' with { type: 'json' }

/** The classes of the shell's stylesheet, the only ones a tree's `className` may use: an app ships no CSS of its own. */
export const shellClasses: ReadonlySet<string> = new Set(shellClassList)

/** A class an element of a tree uses that the shell's stylesheet does not have: where the element is, and the named tree it came from, if any. */
export type UnknownClass = { name: string; path: string; from?: string }

// The props that take classes: every element's `className`, and the classes of a part some draw, such as an
// ActionGroup's line or a FunctionData's loading and failure lines
const classProps = (props: LayoutNode['props']) => Object.keys(props).filter((name) => name === 'className' || name.endsWith('ClassName'))

/** The classes the elements of `tree` use that `known` does not have, each once per element and prop that uses it. */
export const unknownClasses = (tree: LayoutNode, known: ReadonlySet<string> = shellClasses): UnknownClass[] => {
  const found: UnknownClass[] = []
  walkTree(tree, (node, at) => {
    for (const prop of classProps(node.props)) {
      const value = node.props[prop]
      if (typeof value !== 'string') continue
      for (const name of value.split(/\s+/)) if (name !== '' && !known.has(name)) found.push({ name, path: at.path, ...(node.from !== undefined && { from: node.from }) })
    }
  })
  return found
}
