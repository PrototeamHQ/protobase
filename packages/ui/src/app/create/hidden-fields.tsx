import { useEffect, useMemo } from 'react'
import { fieldPlaces, hiddenEverywhere, type LayoutNode } from '@protobase/layout'
import { useStackConditions } from '../pages/use-conditions'

// A create page that clears what it hides (`clearHidden`) sends a field no condition lets show as empty: which those are
// follows from where its tree asks each field and the conditions over the form it shows under.

/** The field a `FieldInput` asks. */
export const inputSource = (node: LayoutNode) => (node.type === 'FieldInput' && typeof node.props.source === 'string' ? node.props.source : undefined)

/** The fields of `tree` that show in none of their places, as the form is now. */
export const useHiddenFields = (tree: LayoutNode) => {
  const places = useMemo(() => fieldPlaces(tree, inputSource), [tree])
  const whens = useMemo(() => [...new Set([...places.values()].flatMap((list) => list.flatMap((place) => [...place.must, ...place.mustNot])))], [places])
  const holding = useStackConditions(whens, [])
  return [...places].flatMap(([name, list]) => (hiddenEverywhere(list, (when) => holding[whens.indexOf(when)]) ? [name] : []))
}

/** Tells `onHidden` the fields of `tree` that show in none of their places, again as the form changes. Draws nothing. */
export const HiddenFields = ({ tree, onHidden }: { tree: LayoutNode; onHidden: (names: ReadonlySet<string>) => void }) => {
  const hidden = useHiddenFields(tree)
  const key = hidden.join(',')
  useEffect(() => onHidden(new Set(hidden)), [key])
  return null
}

/** The fields each `FieldInput` of `tree` empties when the person changes its own, by its field. */
export const fieldClears = (tree: LayoutNode): Record<string, string[]> => {
  const clears: Record<string, string[]> = {}
  const visit = (node: LayoutNode) => {
    const source = node.custom ? undefined : inputSource(node)
    if (source !== undefined && Array.isArray(node.props.clears)) clears[source] = [...new Set([...(clears[source] ?? []), ...node.props.clears.map(String)])]
    for (const child of node.children) if (typeof child !== 'string') visit(child)
    for (const value of Object.values(node.props)) for (const element of Array.isArray(value) ? value : [value]) if (typeof element === 'object' && element !== null && 'type' in element && 'children' in element) visit(element as LayoutNode)
  }
  visit(tree)
  return clears
}
