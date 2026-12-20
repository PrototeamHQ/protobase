import { useEffect } from 'react'
import { formInputTypes, secretInputNames, walkOwnForm, type LayoutNode } from '@protobase/layout'
import type { ParamChange } from '../pages/page-params'

// A page's form that keeps its answers (`keepAnswers`) holds its inputs' values in the page's address, as text: a
// checklist's ids split by commas, never a secret input's value, which goes only to the form's own call.

// The inputs whose values the address holds, by name, with whether each holds a list
const keptInputs = (tree: LayoutNode) => {
  const secrets = new Set(secretInputNames(tree))
  const inputs = new Map<string, boolean>()
  walkOwnForm(tree, (node) => {
    // A list of items keeps none: they come from a read, not from the address
    if (node.custom || !formInputTypes.has(node.type) || node.type === 'ItemsInput' || typeof node.props.name !== 'string' || secrets.has(node.props.name)) return
    inputs.set(node.props.name, node.type === 'Checklist' || (node.type === 'RecordInput' && node.props.multiple === true))
  })
  return inputs
}

/** The values the address gives the form's inputs, a checklist's as the list of its ids. */
export const givenAnswers = (tree: LayoutNode, given: Readonly<Record<string, string>>) =>
  Object.fromEntries(
    [...keptInputs(tree)].flatMap(([name, list]) => {
      const value = given[name]
      if (value === undefined) return []
      return [[name, list ? value.split(',').filter((id) => id !== '') : value]]
    }),
  )

const keptText = (value: unknown) => {
  if (Array.isArray(value)) return value.length === 0 ? undefined : value.map(String).join(',')
  return value === undefined || value === null || value === '' ? undefined : String(value)
}

/** The change of the page's parameters that keeps `values`, the form's: none when the address holds them already. */
export const keptChange = (tree: LayoutNode, values: Readonly<Record<string, unknown>>, given: Readonly<Record<string, string>>): ParamChange =>
  Object.fromEntries([...keptInputs(tree).keys()].flatMap((name) => (keptText(values[name]) === given[name] ? [] : [[name, keptText(values[name])]])))

/** Writes the form's values into the page's address as they change, in place, leaving no entry in the history. */
export const KeepAnswers = ({ tree, values, given, replace }: { tree: LayoutNode; values: Readonly<Record<string, unknown>>; given: Readonly<Record<string, string>>; replace: (change: ParamChange) => void }) => {
  const change = keptChange(tree, values, given)
  // An emptied answer is a change too: by its entries, as the change of an object would drop its undefined values
  const text = JSON.stringify(Object.entries(change))
  useEffect(() => {
    if (Object.keys(change).length > 0) replace(change)
  }, [text])
  return null
}
