import { defineBlock } from './create-node'
import type { Styled } from './block-props'
import type { TextLine } from './text-lines'
import type { LayoutChildren, LayoutNode } from './node'
import { createPageDataTypes } from './create-page'
import { formInputTypes } from './form-input-types'
import { walkTree, type Scope } from './walk'
import { walkOwnForm } from './items-input'

// A dialog's form: the inputs it asks for, read as `@form.<name>`; the API functions it reads, each answer the record
// its children read and `@data.<name>` elsewhere; and where the errors no input claims show.

/** A text, or a `<Trans i18nKey="..." />` in the reader's language. */
/** A text it shows: a text, a `<Trans>`, or lines of which it shows the first whose `when` holds. */
type Shown = string | LayoutNode | TextLine[]

/**
 * A choice, `{ id, name }`, as react-admin's and `SelectInput`'s are, with a `description` that says what it means and,
 * in a `Select`, the links of `images` that show it, such as screenshots of what a start choice makes.
 */
export type FormChoice = { id: string | number; name: string; description?: string; /** In a Checklist, ticking this choice ticks and locks the others. */ coversAll?: boolean; images?: string[]; /** Lines a card shows under its description, each of its own, such as the hosts a choice gives. */ details?: string[] }

/**
 * What every input takes: `name`, which `@form.<name>` reads and a problem's `field` names; its `label` and `help`;
 * `required`, refused empty before the flow goes on; and `defaultValue`, its form value until it is changed, which may
 * hold `{{…}}` slots. An input a `Show` hides keeps its value.
 */
type InputBase = {
  name: string
  /** `false` shows none, nor a lone required mark, for an input whose own content names it, such as a checklist's boxes. */
  label: Shown | false
  /** Shows no label, as `false`, yet names the input by `label` to a screen reader, such as a rename's box whose dialog title says what it is. */
  labelHidden?: boolean
  /** Its help under it; as lines, the first whose `when` holds, such as `[{ when: '@form.name:*', text: 'Its address: {{@data.slug.slug}}' }]`. */
  help?: Shown | TextLine[]
  required?: boolean
  defaultValue?: string | number
}

/**
 * A line of text; `type` `multiline` takes several lines, which its value keeps, `email` one email address, `number` a number, `date` a date as `YYYY-MM-DD`, and
 * `checkbox` a box to tick, `true` while ticked and `false` else, its label beside it, and
 * `secret` a secret, such as an API key, masked and never offered to save or fill, and `password` one in the browser's
 * own password field, announced as one and saved by its password manager as `autoComplete` says. A secret's value goes only to the
 * calls of its own dialog's button: no text, condition, function read, later step or go step reads it, and it takes no
 * `defaultValue`.
 */
export type InputProps = InputBase & {
  type?: 'text' | 'multiline' | 'email' | 'number' | 'date' | 'checkbox' | 'secret' | 'secret-multiline' | 'password'
  /** With `type` `password`, what the browser may save or fill in it: `new-password` (default), `current-password` or `off`. */
  autoComplete?: 'new-password' | 'current-password' | 'off'
  /**
   * The fewest characters it takes, such as 10 for a reason, refused with the browser's own message for a field too
   * short, as a field with `minlength` says it.
   */
  minLength?: number
  /**
   * Refuses an answer left out (with `required`) or no email address (with `type` `email`) in the browser's own words, as
   * a field the browser checks says them, such as "Please fill out this field.", in place of Protobase's.
   */
  browserChecks?: boolean
  /**
   * Rules the answer must each match, a regular expression with its own words, checked in order, such as
   * `[{ match: '^[a-z0-9-]+$', text: 'Use lowercase letters, digits and hyphens' }, { match: '^(?!.*--)', text: 'Use one hyphen at a time' }]`.
   */
  patterns?: Array<{ match: string; text: string }>
  /** `trimmed-lowercase` checks the answer trimmed and lowercased, as the call will take it, without changing what is typed. */
  checkAs?: 'trimmed-lowercase'
  /**
   * Adds a button that opens the camera and reads a barcode or QR code into it. With `type` `multiline` each code goes on
   * a line of its own under what is there, and the camera stays open for the next one; otherwise the code takes its place.
   */
  scan?: boolean
  /** With `required`, what it says when left empty, such as "Choose an address", in place of Protobase's. */
  requiredText?: string
  /** Shows its first problem in place of its help as it is typed, an empty answer's too, such as "Choose an address". */
  live?: boolean
  /**
   * A refusal of the form's that names no input, such as a server's `{ error: { message } }`, shows in place of its help,
   * ahead of its live problem and not in the form's error box, without marking it invalid, as an address field that
   * says the server's words under it does; the first input that takes one, of those that draw.
   */
  takesRefusal?: boolean
  /** With `type` `number`, the browser's own number field with its arrows, which a screen reader calls a spin button, such as a port. */
  spin?: boolean
  /** A hint shown in the empty box, such as `/srv/vms`, its `{{…}}` slots filled where it draws. */
  placeholder?: string
  /** Fixed text after what is typed, inside the box, such as `.{{@data.domain.name}}` after an app's address; never sent. */
  suffix?: string
  /** Takes the spaces off both ends as it is typed, such as a host name pasted with a space. */
  trim?: boolean
  /** Changes what is typed as it is typed: `lowercase` or `uppercase`, such as a name that may hold small letters only. */
  transform?: 'lowercase' | 'uppercase'
  /** A regular expression the whole answer must match, such as `^[a-z0-9-]+$`, refused with `patternText` otherwise. */
  pattern?: string
  /** What a refusal by `pattern` says under the input. */
  patternText?: string
  /** Refuses the answer while it is still its starting value, such as a rename that leaves the name as it was. */
  changed?: boolean
  /** A condition, such as `@form.myself`, while which it is greyed and cannot be typed in. */
  disabled?: string
  /** With `type` `checkbox`, `card` draws it as a bordered card: the box, its label in bold and its help beside it, which all tick it. */
  look?: 'card'
  /**
   * While one of its lines holds, the value it shows and sends, greyed, its `{{…}}` slots filled where it draws, such as
   * `[{ when: '@form.myself', text: '{{@data.me.email}}' }]`; what was typed comes back once none holds.
   */
  value?: TextLine[]
}

/** Why a `pattern` cannot be one, when it cannot: a regular expression that does not compile. */
export const patternProblem = (pattern: unknown) => {
  if (typeof pattern !== 'string') return
  try {
    new RegExp(pattern, 'u')
    return
  } catch (error) {
    if (error instanceof SyntaxError) return `pattern is no regular expression: ${error.message}`
    throw error
  }
}

/** Whether a tree's element is a secret input, of one line or of several such as a `.env` file's. */
export const isSecretInput = (node: LayoutNode) => !node.custom && node.type === 'Input' && (node.props.type === 'secret' || node.props.type === 'secret-multiline' || node.props.type === 'password')

/** The names of a tree's secret inputs, whose values only the calls of its dialog's button get. */
export const secretInputNames = (tree: LayoutNode) => {
  const names: string[] = []
  walkOwnForm(tree, (node) => {
    if (isSecretInput(node) && typeof node.props.name === 'string') names.push(node.props.name)
  })
  return names
}

/** Whether `value` is a day of the calendar written as `YYYY-MM-DD`, as a `date` input takes it. */
export const isDateText = (value: string) => {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!parts) return false
  const [year, month, day] = parts.slice(1).map(Number) as [number, number, number]
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

/**
 * Choices an API function answers, as a list of choices: `GET /api/functions/<function>` with `query`, its slots filled
 * where the input draws, read again when a value in it changes. With `search`, the input has a search box, whose text
 * the function gets as that query parameter, read again as the person types.
 */
export type FunctionChoices = {
  function: string
  query?: Record<string, string | number | boolean | null>
  search?: string
  /** With `search`, the fewest characters typed before it searches, such as 2; until then it offers nothing. Default 1. */
  searchFrom?: number
  /** With `search`, what a screen reader calls the search box, such as "Their email or name", in place of Protobase's. */
  searchLabel?: string
  /** With `search`, the hint in its empty search box, such as "Type their email or name". */
  searchPlaceholder?: string
}

/**
 * One of `choices`: a constant list, one slot holding a list of them, such as `"{{senders}}"`, or, for a `Select`, the
 * list an API function answers. A text choice, such as an address in a list of them, is its own `id` and `name`.
 */
export type ChoiceInputProps = InputBase & {
  choices: Array<FormChoice | string> | string | FunctionChoices
  /**
   * The value it shows from a read, such as `"{{from}}"`, which is no form value of its own: `@form.<name>` stays empty
   * until another is chosen. A value that is none of the choices is offered first.
   */
  value?: string | number
  /** Names the empty choice, offered while the value is empty, as react-admin's `SelectInput` `emptyText` does. */
  emptyText?: Shown
  /** A `Select`'s sentence in place of its choices once it has none, such as "No user matches" after a search, or "No other server can take it". */
  none?: Shown
  /** With a function's `search`, one box to type in that lists the choices under it, picked with the arrows and Enter, as a combobox, in place of a search box beside the choices. */
  combobox?: boolean
  /**
   * With cards, draws them as a fieldset whose legend is its label, which a screen reader calls a group, in place of a
   * radio group under its label.
   */
  legend?: boolean
  /** With `required`, what it says when nothing is picked, such as "Pick the person from the app's users", in place of Protobase's. */
  requiredText?: string
  /**
   * In a `Select`, offers its choices as cards, one under another, even those of their name alone, in place of a
   * dropdown; `radio` draws a radio button before each card's name, its line under it, and marks the chosen card by
   * its radio alone; `ring` draws the radio too, and rings the chosen card.
   */
  cards?: boolean | 'radio' | 'ring'
}

/**
 * Reads `GET /api/functions/<function>` with `query`, its slots filled where it sits, again when a `@form` value in it
 * changes. Its answer is the record its children read; `@data.<name>` reads it anywhere else in the dialog and in the
 * flow's later steps.
 */
export type FunctionDataProps = {
  name: string
  function: string
  query?: Record<string, string | number | boolean | null>
  /** Outside a form, the app's own sentence over a read that fails, such as "Could not read what would be promoted", in place of "Could not load". */
  failed?: Shown
  /** Outside a form, `line`: a read that fails says only what the server said, in a red line, in place of a box with a title. */
  failure?: 'line'
  /** The line it shows while it first reads, such as "Loading…", in place of a spinner; `false` shows nothing, so the whole answer appears at once. */
  loading?: Shown | false
  /** Tailwind classes for its `loading` line in place of its own look, such as `text-[13px] text-muted-foreground`. */
  loadingClassName?: string
  /** Tailwind classes for its `failure="line"` line in place of its own look, such as `text-[13px] text-danger-text`. */
  failureClassName?: string
  children?: LayoutChildren
}

/**
 * A box to type `value` into, such as the name of what a flow deletes, which it refuses until what is typed is that
 * text: a confirmation that the person means this one.
 */
export type TypedConfirmProps = Omit<InputBase, 'defaultValue'> & { value: string }

/**
 * A box to tick for each of `choices`, a constant list or one slot holding one, its form value the list of the ids
 * ticked, its `defaultValue` the ids ticked to start with, as a list or one slot holding one. `required` refuses it with
 * none ticked, and `all` until every box is: a sign-off that covers each detail.
 */
export type ChecklistProps = Omit<InputBase, 'defaultValue'> & { choices: Array<FormChoice | string> | string | Omit<FunctionChoices, 'search' | 'searchFrom' | 'searchLabel' | 'searchPlaceholder'>; all?: boolean; defaultValue?: Array<string | number> | string }

/**
 * Posts `body` to the API function `function` when its button, `label`, is pressed, its `{{@form.<input>}}` slots filled,
 * a secret input's among them, such as a password that opens a session with another service. Its answer is
 * `@data.<name>`, and its children draw in it once it answered, as a `FunctionData`'s do; a refusal shows under the
 * inputs it names. Pressing it again asks again.
 */
export type FunctionCallProps = {
  name: string
  function: string
  label: Shown
  help?: Shown
  body?: Record<string, unknown>
  /** The inputs that must hold a value before it can be pressed, such as the address of the host it reads. */
  needs?: string[]
  /** The inputs emptied once it answered, such as a password the session it opened no longer needs. */
  clears?: string[]
  /** The inputs whose change forgets its answer, as it was for other answers, such as the host a session is with. */
  resetOn?: string[]
  /**
   * Once it answered, a button of this `label` in place of its own that starts over: it forgets the answer, with what
   * its children drew, and empties the inputs it `clears`, such as "Connect to another host". Inputs put under
   * `<Show when="isNull(@data.<name>)">` hide while it holds an answer, and show again then.
   */
  again?: { label: string; clears?: string[] }
  children?: LayoutChildren
}

/**
 * A button to press, such as "This is the host's key" once the person has compared a key: its form value is `true` once
 * pressed, when it shows no more, until something empties it. `required` holds the form until it is pressed.
 */
export type ConfirmProps = { name: string; label: Shown; help?: Shown; required?: boolean }

/**
 * A record of `resource`, or with `multiple` several, picked with a box to type in that searches them by their search
 * fields or title, as a relation's picker does: its form value the record's key as text, or the list of keys picked.
 * A caller who may not read the resource gets no input. With `can` it offers only the records the person may do that on,
 * each organization's by their role there: `update`, `delete` or an action the resource declares. What the form sends it
 * to must refuse the others, by a function's `picks` or a relation's `.picks()`, or the server stops at startup.
 */
export type RecordInputProps = Omit<InputBase, 'defaultValue'> & { resource: string; can?: string; multiple?: boolean; defaultValue?: string | Array<string | number> }

export const Input = defineBlock<InputProps & Styled>('Input', false)
export const RecordInput = defineBlock<RecordInputProps & Styled>('RecordInput', false)
export const Confirm = defineBlock<ConfirmProps & Styled>('Confirm', false)
export const TypedConfirm = defineBlock<TypedConfirmProps & Styled>('TypedConfirm', false)
export const Checklist = defineBlock<ChecklistProps & Styled>('Checklist', false)
export const Select = defineBlock<ChoiceInputProps & Styled>('Select', false)
export const Segmented = defineBlock<ChoiceInputProps & Styled>('Segmented', false)
export const FunctionData = defineBlock<FunctionDataProps & Styled>('FunctionData', false)
/** Where the errors no input claims show; without one, the dialog shows them first. Takes no props but `className`. */
export const Errors = defineBlock<Styled>('Errors', false)
export const FunctionCall = defineBlock<FunctionCallProps & Styled>('FunctionCall', false)

/**
 * A button that answers the form's input `name` with `value` and presses the form's own button, such as "Choose" on each
 * plan of a function read's answer in an Upgrade dialog: `value="{{id}}"` is that row's, which the flow's call after the
 * dialog reads as `{{@form.plan}}`. One sits in each row of a list the way any block does.
 */
/** `disabled`, a condition, holds it while it holds, such as a plan the app cannot move to: `@read.blockers.value.count > 0`. */
export type ChoiceButtonProps = { name: string; value: string | number | boolean; label: Shown; variant?: 'primary' | 'secondary' | 'danger' | 'ghost'; disabled?: string }
export const ChoiceButton = defineBlock<ChoiceButtonProps & Styled>('ChoiceButton', false)

/** The choices a list holds, each `{ id, name }`, a text being both; `[]` for anything that is no list. */
export const formChoices = (value: unknown): FormChoice[] =>
  Array.isArray(value)
    ? value.flatMap((item): FormChoice[] => {
        if (typeof item === 'string' || typeof item === 'number') return [{ id: item, name: String(item) }]
        const choice = item as Partial<FormChoice> | null
        if (!choice || (typeof choice.id !== 'string' && typeof choice.id !== 'number')) return []
        const images = Array.isArray(choice.images) ? choice.images.filter((image): image is string => typeof image === 'string') : []
        const details = Array.isArray(choice.details) ? choice.details.filter((line): line is string => typeof line === 'string') : []
        return [{ id: choice.id, name: typeof choice.name === 'string' ? choice.name : String(choice.id), ...(choice.coversAll === true && { coversAll: true }), ...(typeof choice.description === 'string' && { description: choice.description }), ...(images.length > 0 && { images }), ...(details.length > 0 && { details }) }]
      })
    : []

/**
 * The function a `Select`'s or a `Checklist`'s choices come from, when they do. A checklist's may come in pages: an
 * answer `{ choices, next_page_token }` has more, read with `page_token` as its query parameter.
 */
export const functionChoicesOf = (node: LayoutNode): FunctionChoices | undefined => {
  const choices = node.props.choices
  return !node.custom && (node.type === 'Select' || node.type === 'Checklist') && typeof choices === 'object' && choices !== null && !Array.isArray(choices) ? (choices as unknown as FunctionChoices) : undefined
}

export { formInputTypes }

/** The blocks only a dialog takes. */
export const dialogOnlyTypes = new Set(['Dialog', 'FunctionData', 'FunctionCall', 'Errors', ...formInputTypes])

/** The names a tree's inputs (`@form`) and function reads (`@data`) go by, each in the order they sit. */
export const formNames = (tree: LayoutNode) => {
  const inputs: string[] = []
  const data: string[] = []
  walkOwnForm(tree, (node) => {
    if (node.custom || typeof node.props.name !== 'string') return
    if (formInputTypes.has(node.type)) inputs.push(node.props.name)
    if (node.type === 'FunctionData' || node.type === 'FunctionCall') data.push(node.props.name)
  })
  return { inputs, data }
}

/**
 * The names a create page's form goes by: its `FieldInput`s' fields and its `CreateCount` (`@form`), and its function
 * reads', files' and connections' answers (`@data`), each in the order they sit.
 */
export const createFormNames = (tree: LayoutNode) => {
  const inputs: string[] = []
  const data: string[] = []
  const counts: string[] = []
  walkTree(tree, (node) => {
    if (node.custom) return
    if (node.type === 'FieldInput' && typeof node.props.source === 'string') inputs.push(node.props.source)
    if (node.type === 'CreateCount' && typeof node.props.name === 'string') counts.push(node.props.name)
    if (createPageDataTypes.has(node.type) && typeof node.props.name === 'string') data.push(node.props.name)
  })
  // A create page that calls a function reads its answer as data too
  if (!tree.custom && tree.type === 'CreatePage' && typeof tree.props.call === 'string') data.push(typeof tree.props.answer === 'string' ? tree.props.answer : 'answer')
  return { inputs, data, counts }
}

/**
 * The scope a tree's root sits in: inside the record of resource `root`, when it has one, and for a dialog or a create
 * page the names its inputs and function reads go by. `data` names reads around the tree, such as the shell's, which
 * `@data.<name>` reads too.
 */
export const treeScope = (tree: LayoutNode, root?: string, data: readonly string[] = [], item = false): Scope => {
  // A dialog a page's action opens on a row of a function read's answer sits in that row, which no model describes
  const scope: Scope = { stack: item ? [{ repeated: false, item: true, block: 'the row its action sits in' }] : [], ...(root !== undefined && { root }) }
  const own = tree.custom || (tree.type !== 'Dialog' && tree.type !== 'CreatePage') ? undefined : tree.type === 'Dialog' ? formNames(tree) : createFormNames(tree)
  if (!own && data.length === 0) return scope
  const counts: readonly string[] = tree.type === 'CreatePage' && !tree.custom ? createFormNames(tree).counts : []
  return { ...scope, form: { inputs: new Set([...(own?.inputs ?? []), ...counts]), data: new Set([...data, ...(own?.data ?? [])]) } }
}
