import { parseTemplatePath, templatePlaceholders } from '@protobase/schema/internal'
import { formInputTypes } from './form-inputs'
import type { LayoutNode } from './node'
import { walkTree } from './walk'

// The inputs each input's `defaultValue` reads through `{{@form.<name>}}`
const defaultReads = (tree: LayoutNode) => {
  const reads = new Map<string, string[]>()
  walkTree(tree, (node) => {
    if (node.custom || !formInputTypes.has(node.type) || typeof node.props.defaultValue !== 'string') return
    const names = templatePlaceholders(node.props.defaultValue).flatMap((path) => {
      const parsed = parseTemplatePath(path)
      return parsed?.kind === 'data' && parsed.variable === 'form' && parsed.names[0] !== undefined ? [parsed.names[0]] : []
    })
    reads.set(String(node.props.name), names)
  })
  return reads
}

/**
 * A `defaultValue` that reads its own input through `@form`, itself or through other inputs' defaults, never settles:
 * each fill feeds the next. One problem per such input, naming the way round.
 */
export const defaultCycleProblems = (tree: LayoutNode) => {
  const reads = defaultReads(tree)
  // The way from `name` back to `start`, through the defaults it reads; `visited` is shared by every branch, so each
  // input is searched once per start
  const wayBack = (start: string, name: string, visited: Set<string>): string[] | undefined => {
    for (const next of reads.get(name) ?? []) {
      if (next === start) return [next]
      if (visited.has(next)) continue
      visited.add(next)
      const rest = wayBack(start, next, visited)
      if (rest) return [next, ...rest]
    }
    return
  }
  return [...reads.keys()].flatMap((name) => {
    const way = wayBack(name, name, new Set([name]))
    return way ? [`the defaultValue of input "${name}" reads itself through @form (${[name, ...way].join(' → ')})`] : []
  })
}
