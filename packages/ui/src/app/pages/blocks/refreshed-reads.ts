import { walkTree, type LayoutNode } from '@protobase/layout'

// The props of a block that name the resources it reads
const readProps = ['resource', 'reference', 'nodes', 'edges']

/** The resources the blocks inside `node` read, each once. */
export const refreshedResources = (node: LayoutNode): string[] => {
  const found = new Set<string>()
  walkTree(node, (inner) => {
    for (const prop of readProps) if (typeof inner.props[prop] === 'string') found.add(inner.props[prop])
  })
  return [...found]
}

/** The functions the function reads inside `node` call, each once. */
export const refreshedFunctions = (node: LayoutNode): string[] => {
  const found = new Set<string>()
  walkTree(node, (inner) => {
    if (!inner.custom && inner.type === 'FunctionData' && typeof inner.props.function === 'string') found.add(inner.props.function)
  })
  return [...found]
}
