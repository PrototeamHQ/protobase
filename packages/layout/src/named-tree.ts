import { blockSpecs } from './block-specs'
import { recordItemBlocks } from '@protobase/schema/internal'
import { createNode, fragmentName, normalizeChildren } from './create-node'
import type { Block, LayoutChildren, NamedTreeModel, TreeNeeds, TreePropKind } from './node'
import { bodyPropProblems } from './tree-props'

// An app's own component, written as a tree of built-in blocks: declared once with the props it takes, used anywhere
// its context fits, and expanded in place by the server as it starts, so a client only ever sees built-in blocks.

/** A prop as a named tree declares it: its kind, with `?` when a use may leave it out, such as `'number?'`. */
export type TreePropDeclaration = TreePropKind | `${TreePropKind}?`

type KindValue = { text: string; number: number; boolean: boolean; field: string; condition: string; elements: LayoutChildren }

type Kind<D> = D extends `${infer K extends TreePropKind}?` ? K : D extends TreePropKind ? D : never

type Optional<D> = { [K in keyof D]: D[K] extends `${string}?` ? K : never }[keyof D]

/** The props a use of a named tree takes, typed from their declarations. */
export type TreeProps<D extends Record<string, TreePropDeclaration>> = { [K in Exclude<keyof D, Optional<D>>]: KindValue[Kind<D[K]>] } & {
  [K in Optional<D>]?: KindValue[Kind<D[K]>]
}

export type TreeOptions<D extends Record<string, TreePropDeclaration>> = {
  /** The context it must sit in: `record`, `list`, `form` (a dialog's or a create page's) or `page`, anywhere, the default. */
  needs?: TreeNeeds
  /** Fields the record around it must have, which its body reads where the checks cannot see, such as in a prop's condition. */
  fields?: string[]
  /** The props it takes, by name, each with its kind. */
  props?: D
}

/** A named tree as JSX uses it: `<DueBadge soonDays={3} />` is an element of type `Component` the server expands. */
export type NamedTree<P> = Block<P> & { readonly tree: NamedTreeModel }

const treeName = /^[A-Z][A-Za-z0-9]*$/
// The record's items' blocks, which a record page's `RecordMain` holds, are named as built-in blocks are
const recordItemNames: ReadonlySet<string> = new Set(recordItemBlocks)
const propName = /^[A-Za-z_][A-Za-z0-9_]*$/
const kinds: ReadonlySet<string> = new Set<TreePropKind>(['text', 'number', 'boolean', 'field', 'condition', 'elements'])
const needsValues: ReadonlySet<string> = new Set<TreeNeeds>(['record', 'list', 'form', 'page'])

// The file of the code that called `tree()`: the first frame of the stack outside this file
const declaringFile = () => {
  const files = (new Error().stack ?? '').split('\n').flatMap((line) => {
    const match = /\(?((?:file:\/\/)?[^\s()]+?):\d+:\d+\)?\s*$/.exec(line.trim())
    return match ? [match[1]!] : []
  })
  return files.find((file) => file !== files[0]) ?? 'an unknown file'
}

const declaredProps = (name: string, props: Record<string, string>): NamedTreeModel['props'] =>
  Object.fromEntries(
    Object.entries(props).map(([prop, declaration]) => {
      if (!propName.test(prop)) throw new Error(`tree('${name}') declares a prop "${prop}", which is no name: use letters, digits and _`)
      const optional = declaration.endsWith('?')
      const kind = optional ? declaration.slice(0, -1) : declaration
      if (!kinds.has(kind)) throw new Error(`tree('${name}') declares the prop "${prop}" as "${declaration}": use ${[...kinds].join(', ')}, with ? when a use may leave it out`)
      if (prop === 'children' && kind !== 'elements') throw new Error(`tree('${name}') declares children as "${declaration}": children are elements`)
      return [prop, { kind: kind as TreePropKind, optional }]
    }),
  )

/**
 * Declares a named tree: `tree('DueBadge', { needs: 'record', props: { soonDays: 'number?' } }, ({ props }) => ...)`.
 * Its body is built once, here, with each prop read as its reference, `{{@props.soonDays}}` in text and slots and
 * `@props.soonDays` as a name in a condition, which each use's value replaces as the server expands it. Export it and
 * import it where it is used; the server finds it through the trees that use it.
 */
export const tree = <const D extends Record<string, TreePropDeclaration> = Record<never, never>>(
  name: string,
  options: TreeOptions<D>,
  body: ((input: { props: Required<TreeProps<D>> }) => LayoutChildren) | LayoutChildren,
): NamedTree<TreeProps<D>> => {
  if (!treeName.test(name)) throw new Error(`Named tree "${name}" must be PascalCase, such as DueBadge`)
  if (Object.hasOwn(blockSpecs, name) || recordItemNames.has(name) || name === fragmentName || name === 'Component') throw new Error(`"${name}" is a built-in block; give the named tree another name`)
  const needs = options.needs ?? 'page'
  if (!needsValues.has(needs)) throw new Error(`tree('${name}') needs "${needs}": use ${[...needsValues].join(', ')}`)
  const fields = options.fields ?? []
  if (fields.length > 0 && needs !== 'record') throw new Error(`tree('${name}') names fields, which only a record has: add needs: 'record'`)
  if (!fields.every((field) => typeof field === 'string' && field.trim() !== '')) throw new Error(`tree('${name}') fields must be field names`)
  const props = declaredProps(name, options.props ?? {})
  const references = Object.fromEntries(Object.keys(props).map((prop) => [prop, `{{@props.${prop}}}`]))
  const children = normalizeChildren(typeof body === 'function' ? body({ props: references as Required<TreeProps<D>> }) : body, `tree('${name}')`)
  const problems = bodyPropProblems(children, props)
  if (problems.length > 0) throw new Error(`tree('${name}') ${problems.join('; ')}`)
  const model: NamedTreeModel = { name, file: declaringFile(), needs, fields, props, body: children }
  const block: NamedTree<TreeProps<D>> = Object.assign((given: TreeProps<D>) => createNode(block, given as Record<string, unknown>), { blockName: name, custom: false, tree: model })
  return block
}
