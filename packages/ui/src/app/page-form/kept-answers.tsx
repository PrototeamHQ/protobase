import { useEffect } from 'react'
import { formChoices, formInputTypes, secretInputNames, walkOwnForm, type LayoutNode } from '@protobase/layout'
import type { ParamChange } from '../pages/page-params'

// A page's form that keeps its answers (`keepAnswers`) holds its inputs' values in the page's address, as text: a
// checklist's ids split by commas, never a secret input's value, which goes only to the form's own call, and never the
// press of a Confirm, a TypedConfirm or a ChoiceButton, which a link must not make for the person. Each comes back in
// its input's own type: a box ticked as `true`, a record's key as its resource's key field holds it.

/**
 * How an input's value goes back from its text: as text, a list, a box's tick, or a record's key or keys; with `ids`,
 * the input's fixed choices, each as the choice's own id, a number among them.
 */
type Kept = { kind: 'text'; ids?: ReadonlyArray<string | number> } | { kind: 'list'; ids?: ReadonlyArray<string | number> } | { kind: 'tick' } | { kind: 'record'; resource: string; multiple: boolean }

// The ids of an input's fixed choices, none for choices a function or a slot answers
const fixedIds = (choices: unknown) => (Array.isArray(choices) ? formChoices(choices).map((choice) => choice.id) : undefined)

// A choice's id from its text, as the choice gives it; the text as it is for none
const idOf = (text: string, ids: ReadonlyArray<string | number> | undefined) => ids?.find((id) => String(id) === text) ?? text

// The presses a link may not make for the person, so the address keeps none of them
const pressed = new Set(['Confirm', 'TypedConfirm', 'ChoiceButton'])

// The inputs whose values the address holds, by name, with how each goes back from its text
const keptInputs = (tree: LayoutNode) => {
  const secrets = new Set(secretInputNames(tree))
  const inputs = new Map<string, Kept>()
  walkOwnForm(tree, (node) => {
    // A list of items keeps none: they come from a read, not from the address
    if (node.custom || !formInputTypes.has(node.type) || node.type === 'ItemsInput' || pressed.has(node.type) || typeof node.props.name !== 'string' || secrets.has(node.props.name)) return
    if (node.type === 'RecordInput') inputs.set(node.props.name, { kind: 'record', resource: String(node.props.resource), multiple: node.props.multiple === true })
    else if (node.type === 'Checklist') inputs.set(node.props.name, { kind: 'list', ...withIds(node.props.choices) })
    else if (node.type === 'Input' && node.props.type === 'checkbox') inputs.set(node.props.name, { kind: 'tick' })
    else inputs.set(node.props.name, { kind: 'text', ...(node.type === 'Select' || node.type === 'Segmented' ? withIds(node.props.choices) : {}) })
  })
  return inputs
}

const withIds = (choices: unknown) => {
  const ids = fixedIds(choices)
  return ids ? { ids } : {}
}

// A record's key from its text, a number where the resource's key field holds one
const keyOf = (text: string, numeric: boolean) => (numeric && /^-?\d+$/.test(text) ? Number(text) : text)

/**
 * The values the address gives the form's inputs, each in its own type: a checklist's as the list of its ids, a box's
 * as its tick, a record's key as its resource's key field holds it, as `numericKey` says of a resource.
 */
export const givenAnswers = (tree: LayoutNode, given: Readonly<Record<string, string>>, numericKey: (resource: string) => boolean = () => false) =>
  Object.fromEntries(
    [...keptInputs(tree)].flatMap(([name, kept]): Array<[string, unknown]> => {
      const value = given[name]
      if (value === undefined) return []
      const ids = () => value.split(',').filter((id) => id !== '')
      if (kept.kind === 'list') return [[name, ids().map((id) => idOf(id, kept.ids))]]
      if (kept.kind === 'tick') return [[name, value === 'true']]
      if (kept.kind === 'record') return [[name, kept.multiple ? ids().map((id) => keyOf(id, numericKey(kept.resource))) : keyOf(value, numericKey(kept.resource))]]
      return [[name, idOf(value, kept.ids)]]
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
