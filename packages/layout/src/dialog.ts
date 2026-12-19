import { defineBlock } from './create-node'
import type { Styled } from './block-props'
import { structureProblems } from './check-structure'
import { formNames, secretInputNames, treeScope } from './form-inputs'
import { isLayoutNode, type LayoutChildren, type LayoutNode } from './node'
import type { ReadPlan } from './read-plan'
import { walkTree } from './walk'

// A dialog layout: a tree rooted in a `Dialog`, compiled to data like a page's, that a flow action (`a.flow`) opens on
// the record it runs on. Its `{{…}}` slots read that record, its inputs `@form` and its function reads `@data`.

/** A dialog's root: its `title`, and `description`, the text above what it asks, as an action's `confirm` is. */
export type DialogProps = { title: string | LayoutNode; description?: string | LayoutNode; children?: LayoutChildren }

export const Dialog = defineBlock<DialogProps & Styled>('Dialog', false)

/** A dialog as `/api/meta` serves it, once per resource whose flows open it, `@root` being that resource's record. */
export type DialogModel = {
  /** Its name, which a flow's `{ dialog: '<name>' }` step opens. */
  name: string
  /** The resource of the record it opens on; set as `/api/meta` serves it. */
  resource?: string
  tree: LayoutNode
  /** The reads that draw `tree`, as the build plans them; `/api/meta` sends each caller the plan of their own dialog. */
  reads?: ReadPlan
}

export type DialogDefinition = { readonly kind: 'dialog'; readonly name: string; toModel(): DialogModel }

const dialogName = /^[a-z][a-zA-Z0-9_-]*$/

const twice = (names: string[]) => [...new Set(names.filter((name, index) => names.indexOf(name) !== index))]

/** Problems of a dialog's tree that need no models: a `Dialog` root, the blocks a record's tree takes, and names used once. */
export const dialogProblems = (tree: LayoutNode): string[] => {
  if (tree.custom || tree.type !== 'Dialog') return [`the root element is <${tree.type}>, it must be <Dialog>`]
  // Its slots read the record the flow runs on, so it is checked as a record page's tree is
  const problems = structureProblems(tree, treeScope(tree, ''), { dialog: true })
  const { inputs, data } = formNames(tree)
  return [
    ...problems,
    ...secretProblems(tree),
    ...twice(inputs).map((name) => `two inputs are named "${name}"; @form.${name} reads one`),
    ...twice(data).map((name) => `two <FunctionData> are named "${name}"; @data.${name} reads one`),
  ]
}

// The text of every prop of the tree but a secret input's own, where a `@form.<name>` would show or send its value
const propTexts = (node: LayoutNode): string[] => {
  if (!node.custom && node.type === 'Input' && node.props.type === 'secret') return []
  const texts: string[] = []
  const collect = (value: unknown): void => {
    if (typeof value === 'string') texts.push(value)
    else if (isLayoutNode(value)) texts.push(...propTexts(value))
    else if (Array.isArray(value)) value.forEach(collect)
    else if (typeof value === 'object' && value !== null) Object.values(value).forEach(collect)
  }
  collect(node.props)
  for (const child of node.children) texts.push(...(typeof child === 'string' ? [child] : propTexts(child)))
  return texts
}

// A secret input with a default, or whose value the dialog reads anywhere, which would show it or send it elsewhere
const secretProblems = (tree: LayoutNode) => {
  const names = secretInputNames(tree)
  if (names.length === 0) return []
  const texts = propTexts(tree)
  const defaults: string[] = []
  walkTree(tree, (node) => {
    if (!node.custom && node.type === 'Input' && node.props.type === 'secret' && node.props.defaultValue !== undefined) defaults.push(String(node.props.name))
  })
  return [
    ...defaults.map((name) => `the secret input "${name}" takes no defaultValue`),
    ...names.filter((name) => texts.some((text) => new RegExp(`@form\\.${name}(?![A-Za-z0-9_])`).test(text))).map((name) => `@form.${name} reads the secret input "${name}", whose value only the calls of the dialog's button get`),
  ]
}

/**
 * A dialog layout that flows open by `name`, exported from `config/index.ts` like a page. Checks the tree right away, so
 * a broken layout stops the config from loading; the functions, fields and slots it names are checked against the
 * resources of the flows that open it when the server starts.
 */
export const dialog = (name: string, tree: LayoutNode): DialogDefinition => {
  if (!dialogName.test(name)) throw new Error(`Dialog name "${name}" must start with a lowercase letter and hold only letters, digits, underscores and dashes`)
  const problems = dialogProblems(tree)
  if (problems.length > 0) throw new Error(`Dialog "${name}" is not a valid layout:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
  const model: DialogModel = { name, tree }
  return { kind: 'dialog', name, toModel: () => structuredClone(model) }
}

export const isDialogDefinition = (value: unknown): value is DialogDefinition =>
  typeof value === 'object' && value !== null && (value as DialogDefinition).kind === 'dialog' && typeof (value as DialogDefinition).toModel === 'function'

/** Whether `value` is a dialog's root element. */
export const isDialogTree = (value: unknown): value is LayoutNode => isLayoutNode(value) && !value.custom && value.type === 'Dialog'
