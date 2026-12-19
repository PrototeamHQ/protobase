import { defineBlock } from './create-node'
import type { Styled } from './block-props'
import type { LayoutChildren, LayoutNode } from './node'
import { createPageDataTypes } from './create-page'
import { walkTree, type Scope } from './walk'

// A dialog's form: the inputs it asks for, read as `@form.<name>`; the API functions it reads, each answer the record
// its children read and `@data.<name>` elsewhere; and where the errors no input claims show.

/** A text, or a `<Trans i18nKey="..." />` in the reader's language. */
type Shown = string | LayoutNode

/** A choice, `{ id, name }`, as react-admin's and `SelectInput`'s are. */
export type FormChoice = { id: string | number; name: string }

/**
 * What every input takes: `name`, which `@form.<name>` reads and a problem's `field` names; its `label` and `help`;
 * `required`, refused empty before the flow goes on; and `defaultValue`, its form value until it is changed, which may
 * hold `{{…}}` slots. An input a `Show` hides keeps its value.
 */
type InputBase = { name: string; label: Shown; help?: Shown; required?: boolean; defaultValue?: string | number }

/** A line of text; `type` `email` takes one email address, `number` a number. */
export type InputProps = InputBase & { type?: 'text' | 'email' | 'number' }

/**
 * One of `choices`: a constant list, or one slot holding a list of them, such as `"{{senders}}"`. A text choice, such as
 * an address in a list of them, is its own `id` and `name`.
 */
export type ChoiceInputProps = InputBase & {
  choices: Array<FormChoice | string> | string
  /**
   * The value it shows from a read, such as `"{{from}}"`, which is no form value of its own: `@form.<name>` stays empty
   * until another is chosen. A value that is none of the choices is offered first.
   */
  value?: string | number
  /** Names the empty choice, offered while the value is empty, as react-admin's `SelectInput` `emptyText` does. */
  emptyText?: Shown
}

/**
 * Reads `GET /api/functions/<function>` with `query`, its slots filled where it sits, again when a `@form` value in it
 * changes. Its answer is the record its children read; `@data.<name>` reads it anywhere else in the dialog and in the
 * flow's later steps.
 */
export type FunctionDataProps = { name: string; function: string; query?: Record<string, string | number | boolean | null>; children?: LayoutChildren }

export const Input = defineBlock<InputProps & Styled>('Input', false)
export const Select = defineBlock<ChoiceInputProps & Styled>('Select', false)
export const Segmented = defineBlock<ChoiceInputProps & Styled>('Segmented', false)
export const FunctionData = defineBlock<FunctionDataProps & Styled>('FunctionData', false)
/** Where the errors no input claims show; without one, the dialog shows them first. Takes no props but `className`. */
export const Errors = defineBlock<Styled>('Errors', false)

/** The choices a list holds, each `{ id, name }`, a text being both; `[]` for anything that is no list. */
export const formChoices = (value: unknown): FormChoice[] =>
  Array.isArray(value)
    ? value.flatMap((item): FormChoice[] => {
        if (typeof item === 'string' || typeof item === 'number') return [{ id: item, name: String(item) }]
        const choice = item as Partial<FormChoice> | null
        return choice && (typeof choice.id === 'string' || typeof choice.id === 'number') ? [{ id: choice.id, name: typeof choice.name === 'string' ? choice.name : String(choice.id) }] : []
      })
    : []

/** The blocks that ask for a value, by the name `@form` reads it under. */
export const formInputTypes = new Set(['Input', 'Select', 'Segmented'])

/** The blocks only a dialog takes. */
export const dialogOnlyTypes = new Set(['Dialog', 'FunctionData', 'Errors', ...formInputTypes])

/** The names a tree's inputs (`@form`) and function reads (`@data`) go by, each in the order they sit. */
export const formNames = (tree: LayoutNode) => {
  const inputs: string[] = []
  const data: string[] = []
  walkTree(tree, (node) => {
    if (node.custom || typeof node.props.name !== 'string') return
    if (formInputTypes.has(node.type)) inputs.push(node.props.name)
    if (node.type === 'FunctionData') data.push(node.props.name)
  })
  return { inputs, data }
}

/**
 * The names a create page's form goes by: its `FieldInput`s' fields (`@form`), and its function reads', files' and
 * connections' answers (`@data`), each in the order they sit.
 */
export const createFormNames = (tree: LayoutNode) => {
  const inputs: string[] = []
  const data: string[] = []
  walkTree(tree, (node) => {
    if (node.custom) return
    if (node.type === 'FieldInput' && typeof node.props.source === 'string') inputs.push(node.props.source)
    if (createPageDataTypes.has(node.type) && typeof node.props.name === 'string') data.push(node.props.name)
  })
  return { inputs, data }
}

/**
 * The scope a tree's root sits in: inside the record of resource `root`, when it has one, and for a dialog or a create
 * page the names its inputs and function reads go by.
 */
export const treeScope = (tree: LayoutNode, root?: string): Scope => {
  const scope: Scope = { stack: [], ...(root !== undefined && { root }) }
  if (tree.custom || (tree.type !== 'Dialog' && tree.type !== 'CreatePage')) return scope
  const { inputs, data } = tree.type === 'Dialog' ? formNames(tree) : createFormNames(tree)
  return { ...scope, form: { inputs: new Set(inputs), data: new Set(data) } }
}
