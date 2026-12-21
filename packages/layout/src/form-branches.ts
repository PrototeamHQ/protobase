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

/** When one place of a field shows: while each condition of `must` holds and none of `mustNot`. */
export type FieldPlace = { must: string[]; mustNot: string[] }

/**
 * Each place a field is asked, by the field, with the conditions it shows under: a `Show`'s `when` for its children and
 * not for its `fallback`; a `Match`'s `when`, and none before it in its `Switch`; none of them for the `Switch`'s
 * `fallback`. A place under no condition always shows.
 */
export const fieldPlaces = (tree: LayoutNode, ask: (node: LayoutNode) => string | undefined): Map<string, FieldPlace[]> => {
  const found = new Map<string, FieldPlace[]>()
  const visit = (node: LayoutNode, place: FieldPlace) => {
    const name = node.custom ? undefined : ask(node)
    if (name !== undefined) found.set(name, [...(found.get(name) ?? []), place])
    const and = (must: string[], mustNot: string[] = []): FieldPlace => ({ must: [...place.must, ...must], mustNot: [...place.mustNot, ...mustNot] })
    const show = !node.custom && node.type === 'Show' ? String(node.props.when) : undefined
    const matches = !node.custom && node.type === 'Switch' ? node.children.filter((child): child is LayoutNode => isLayoutNode(child) && !child.custom && child.type === 'Match').map((match) => String(match.props.when)) : undefined
    let at = 0
    for (const child of node.children) {
      if (!isLayoutNode(child)) continue
      if (show !== undefined) visit(child, and([show]))
      else if (matches && !child.custom && child.type === 'Match') {
        visit(child, and([matches[at]!], matches.slice(0, at)))
        at += 1
      } else visit(child, place)
    }
    for (const [prop, value] of Object.entries(node.props)) {
      const fallback = prop === 'fallback' ? (show !== undefined ? and([], [show]) : matches ? and([], matches) : place) : place
      for (const element of elements(value)) visit(element, fallback)
    }
    for (const child of node.fallback ?? []) if (isLayoutNode(child)) visit(child, place)
  }
  visit(tree, { must: [], mustNot: [] })
  return found
}

/** Whether a field shows in none of its places, by whether each condition holds; a condition still reading hides nothing. */
export const hiddenEverywhere = (places: readonly FieldPlace[], holds: (when: string) => boolean | undefined) =>
  places.every((place) => place.must.some((when) => holds(when) === false) || place.mustNot.some((when) => holds(when) === true))
