import { defineBlock } from './create-node'
import type { TextLine } from './text-lines'
import type { Styled } from './block-props'
import { structureProblems } from './check-structure'
import { askedTogether } from './form-branches'
import { formInputTypes } from './form-input-types'
import { formNames, treeScope } from './form-inputs'
import { walkOwnForm } from './items-input'
import { secretReadProblems } from './form-secrets'
import { isLayoutNode, type LayoutChildren, type LayoutNode } from './node'
import type { ReadPlan } from './read-plan'
import { walkTree } from './walk'

// A dialog layout: a tree rooted in a `Dialog`, compiled to data like a page's, that a flow action (`a.flow`) opens on
// the record it runs on. Its `{{…}}` slots read that record, its inputs `@form` and its function reads `@data`.

/** A dialog's root: its `title`, and `description`, the text above what it asks, as an action's `confirm` is. */
export type DialogProps = {
  title: string | LayoutNode
  description?: string | LayoutNode
  /**
   * A condition over its form while which its button is held, rather than saying what is missing when pressed, such as
   * `NOT @form.valid` for Approve until each box of a sign-off checklist with `all` is ticked.
   */
  submitDisabled?: string
  /**
   * Its button's words as lines, the first whose `when` holds, such as `[{ when: '@form.sending', text: 'Saving…' }]`
   * while its calls run; the action's label, or the `Action`'s `submit`, when none holds.
   */
  submit?: TextLine[]
  /** The button that closes a last dialog that only shows something, such as steps to copy: "Close" by default, such as "Done". */
  close?: string
  /**
   * `false` draws no button of its own, its `ChoiceButton`s answering it, such as a plan's tiles; Cancel is then Close, or
   * `close`. A condition draws its button only while it holds, such as `@read.servers.value.count > 0`, with Close alone
   * otherwise, as when a sentence takes the form's place.
   */
  button?: false | string
  /**
   * Stays open once its calls ran, with Close alone, its children reading what they answered as `@data.<name>` and
   * `@form.sent`, such as "The move is on its way" under a `Show when="@form.sent"`; a condition over what its calls
   * answered stays only while it holds, such as `@data.change.unchanged = true` for a plan change that left the app as
   * it was, and else ends the flow as without it.
   */
  stays?: boolean | string
  /** Holds Cancel while its calls run, as a dialog that must not close mid-save does; it stays usable by default. */
  holdCancel?: boolean
  /** An × in its header that closes it, named Close, as a phone's sheet has. */
  closeButton?: boolean
  /** `close` puts focus on that × as it opens, in place of its first input, drawing the × too; `none` leaves focus where it was. */
  initialFocus?: 'close' | 'none'
  /** Holds it while its calls run: Esc and a press outside do nothing, and Cancel is held, as a move that must not be left half done. */
  holdClose?: boolean
  /**
   * In a flow, a button of these words that goes back to the dialog before it, such as `Back`, with what was answered
   * there kept, and what was answered here kept too for when the person comes forward again.
   */
  back?: string
  /** With `back`, the earlier dialog of the flow it goes back to, by name, such as the repository's after a check stopped; the one before when omitted. */
  backTo?: string
  /** Opens once its function reads answered, as a dialog that shows the server it was read from, rather than opening first and filling in. */
  opensAfterRead?: boolean
  children?: LayoutChildren
}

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
  const { data } = formNames(tree)
  // One input in each branch of a Show or Switch asks for one answer, as only one of them draws; two that can draw
  // together are refused, but `ChoiceButton`s, each a choice of the one answer. A list's item inputs are each item's
  // own, so they are not the dialog's
  const own = new Set<LayoutNode>()
  walkOwnForm(tree, (node) => void own.add(node))
  const together = askedTogether(tree, (node) => (own.has(node) && formInputTypes.has(node.type) && node.type !== 'ChoiceButton' && typeof node.props.name === 'string' ? node.props.name : undefined))
  return [
    ...problems,
    ...secretReadProblems(tree, "the calls of the dialog's button"),
    ...together.map((name) => `two inputs are named "${name}" where both can show; @form.${name} reads one, so ask for it once, or in different branches of a <Show> or <Switch>`),
    ...twice(data).map((name) => `two <FunctionData> are named "${name}"; @data.${name} reads one`),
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
