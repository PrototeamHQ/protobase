import { isLayoutNode, type LayoutChild, type LayoutNode } from './node'

// A form may ask for one field in two places that never draw together, such as with other help in each branch of a
// `Show` or a `Switch`: the field is still one value, which either draws. Each place is known by the branches it sits
// in, and two places draw together unless some `Show` or `Switch` holds them in different branches.

// The branches around a place, outermost first: the `Show` or `Switch` holding it, and which of its branches it is in
type Branch = { at: LayoutNode; branch: string }

const elements = (value: unknown): LayoutNode[] => (Array.isArray(value) ? value : [value]).filter((item): item is LayoutNode => isLayoutNode(item as LayoutChild))

/** Each place `ask` finds a name, with the branches around it. */
const places = (tree: LayoutNode, ask: (node: LayoutNode) => string | undefined) => {
  const found: Array<{ name: string; branches: Branch[] }> = []
  const visit = (node: LayoutNode, branches: Branch[]) => {
    const name = node.custom ? undefined : ask(node)
    if (name !== undefined) found.push({ name, branches })
    const exclusive = !node.custom && (node.type === 'Show' || node.type === 'Switch')
    node.children.forEach((child, index) => {
      if (!isLayoutNode(child)) return
      // A Show's children are one branch; each Match of a Switch is a branch of its own
      const branch = !exclusive ? undefined : node.type === 'Show' ? 'shown' : `match-${index}`
      visit(child, branch === undefined ? branches : [...branches, { at: node, branch }])
    })
    for (const [prop, value] of Object.entries(node.props)) {
      for (const element of elements(value)) visit(element, exclusive && prop === 'fallback' ? [...branches, { at: node, branch: 'fallback' }] : branches)
    }
    for (const child of node.fallback ?? []) if (isLayoutNode(child)) visit(child, branches)
  }
  visit(tree, [])
  return found
}

// Whether two places sit in different branches of one Show or Switch, so they never draw together
const apart = (one: Branch[], other: Branch[]) => one.some((outer) => other.some((inner) => inner.at === outer.at && inner.branch !== outer.branch))

/** The names `ask` finds in two places of `tree` that can draw together, each once. */
export const askedTogether = (tree: LayoutNode, ask: (node: LayoutNode) => string | undefined) => {
  const found = places(tree, ask)
  const twice = new Set<string>()
  found.forEach((place, index) => {
    if (found.slice(index + 1).some((other) => other.name === place.name && !apart(place.branches, other.branches))) twice.add(place.name)
  })
  return [...twice]
}
