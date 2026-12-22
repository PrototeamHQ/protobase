import type { AppAddress } from '@protobase/schema'
import type { TextLine } from './text-lines'
import type { Styled } from './block-props'
import { defineBlock } from './create-node'
import type { LayoutChildren, LayoutNode } from './node'
import type { CountedText } from './counted-text'

// A form on a page: the inputs a dialog takes, outside one, and a submit that calls an API function or creates records
// of a resource, then shows what it answered (`Answered`) or goes where its answer says.

/** A text, or a `<Trans i18nKey="..." />` in the reader's language. */
/** A text it shows: a text, a `<Trans>`, or lines of which it shows the first whose `when` holds. */
type Shown = string | LayoutNode | TextLine[]

/**
 * A form that asks for its inputs where it sits, such as a page of its own, and sends `body` on `submit`, its
 * `{{@form.<input>}}`, `{{@params.<name>}}` and `{{field}}` slots filled as it is sent. With `call`, it posts the body to
 * that API function, all its inputs by name when it gives none; a `422` answer's `errors` show under the inputs they
 * name. With `create`, the body is the fields of a record of that resource it makes, one, or with `each` one for each
 * item the input of that name holds, whose `{{@form.<each>}}` reads that item, in one transaction. Then its `Answered` part shows, `@data.<answer>` reading the
 * function's answer, with a link to each record made, or it goes `go`, an address or an `https:` or `mailto:` URL whose
 * slots read the answer, in a new tab with `newTab`.
 */
export type FormProps = {
  /** Its button; with `{ one, other }`, the text for how many records it makes, one for each item of `each`, `#` the number. */
  /** Its button; as lines, the first whose `when` holds, such as `[{ when: '@form.sending', text: 'Adding…' }, { when: '@form.myself', text: 'Add yourself' }, { text: 'Add user' }]`. */
  submit: Shown | CountedText | TextLine[]
  call?: string
  body?: Record<string, unknown>
  create?: string
  each?: string
  answer?: string
  go?: string | AppAddress
  /**
   * A condition over what the call answered, `@data.<answer>`, while which it goes to `go`; otherwise it stays and shows
   * its `Answered` part, such as an app made whose repository could not be set up.
   */
  goWhen?: string
  newTab?: boolean
  /**
   * Keeps its inputs' values in the page's address as they change, and starts from them, so a reload or a copied link
   * opens the form as it stood. A secret input's value never goes there; a checklist's ids go as one text, split by
   * commas.
   */
  keepAnswers?: boolean
  /**
   * With `create` and `each`, makes the records one after another instead of in one transaction, so those made stay when
   * a later one is refused: the form then shows the refusal under `errorTitle` with a link to each record made.
   */
  oneByOne?: boolean
  /** `line`: a refusal that names no input shows as a red line right above its button, the server's words alone, in place of a box at its top. */
  /**
   * `group`: in an `ActionGroup`, such as a part's Save beside its Remove and Deploy, a refusal that names no input
   * shows in the group's one line, and a send holds the group's other buttons, as its `Action`s do.
   */
  failure?: 'line' | 'group'
  /** What sits beside its button, after it in its row, such as a `Link` back: Cancel to the Network page. */
  beside?: LayoutChildren
  /**
   * Keys of `body` it leaves out while a condition holds, by key, such as `{ email: '@form.myself', self: 'NOT
   * @form.myself' }` for a form that sends `{ self: true }` for the person themself and `{ email }` for anyone else.
   */
  leaveOut?: Record<string, string>
  /**
   * `compact` draws its fields a step smaller and closer together, its labels and values at 13px, help at 11px and
   * 12px between fields, a `Select`'s radio cards shorter and closer with a smaller radio, and its button row tighter.
   */
  density?: 'compact'
  /** The title over a failure that belongs to no input, such as "Not every VM was imported". */
  errorTitle?: Shown
  /** Once sent, opens the record it made, or its resource's list when it made several, in place of `go` or `Answered`. */
  openMade?: boolean
  /**
   * Once sent, empties its inputs and stays for the next entry, and the page reads again, so what it sent shows at once,
   * such as a list of variables a NAME, value and Save add to; in place of `go`, `openMade` and an `Answered` part.
   */
  again?: boolean
  /**
   * Its inputs and its button side by side in one row from the `sm` breakpoint up, the button level with the inputs'
   * foot, such as NAME, its value and Save; stacked on a phone as without it.
   */
  row?: boolean
  /** Keeps a refusal of its send, and `@form.failed`, while answers change, until the next send, rather than clearing it on the first. */
  keepRefusal?: boolean
  /** Sits in a polite live region, so a screen reader reads its answer, such as its `Answered` part, as it replaces the form. */
  announce?: boolean
  /**
   * Once sent, closes the page's `Open` of this name, and the page reads again, such as the form under "Change address"
   * going back to its link over the address it changed; in place of `go`, `openMade` and an `Answered` part.
   */
  closes?: string
  /**
   * A condition over its answers while which its button is held, rather than saying what is missing when pressed, such
   * as `NOT @form.valid`, or `NOT @form.dirty` for a form that sends nothing unchanged.
   */
  submitDisabled?: string
  /**
   * An API function the form posts its answers to as they change, once typing pauses, but a secret input's; its answer's
   * `errors`, a message by input, show under each input once it holds a value, every one once the button is pressed, and
   * the button is held while there are any.
   */
  validate?: string
  /** With `validate`, shows its problems at once, an empty input's too, such as "Give the repository a name" before anything is typed. */
  validateEmpty?: boolean
  /**
   * With `create`, a relation field of the records made whose record each of its links names too, such as an
   * operation's host: "Add storage pool on rack-1".
   */
  madeWith?: string
  /**
   * Sends only the inputs that show when it is sent: one a `Show` hides is left out, rather than sent with what it held
   * when it was hidden, such as an NFS server typed before a local directory was picked.
   */
  clearHidden?: boolean
  /**
   * With `create` and `each`, an API function that works out the records' fields in place of `body`, for what slots
   * cannot say, such as a list of a record's NICs or notes added on a condition: it is posted `{ items, answers }`, the
   * items of `each` and the form's answers but a secret input's, once, and answers `{ bodies }`, one record's fields for
   * each item, in their order.
   */
  bodiesFrom?: string
  children?: LayoutChildren
}

/**
 * What a form shows once it is sent, in place of its inputs: its children, in the answer as `FunctionData`'s are, so a
 * bare name such as `{{command}}` or a `CodeBlock`'s `source` reads a key of it; `@data.<answer>` reads it too.
 */
export type AnsweredProps = {
  title?: Shown
  /** A button under it that starts the form again, its inputs empty, such as "Add another user". */
  again?: Shown
  /**
   * Moves the focus to its title as it shows, so a screen reader reads what the form did first; a condition does so
   * only while it holds, such as `@data.answer.self = true` for the person who added themself.
   */
  focus?: boolean | string
  /** Draws it as an alert, so a screen reader reads it at once as it replaces the form, such as a made app whose payment was declined. */
  alert?: boolean
  children?: LayoutChildren
}

export const Form = defineBlock<FormProps & Styled>('Form', false)
export const Answered = defineBlock<AnsweredProps & Styled>('Answered', false)

/**
 * A button inside an `Answered` that starts its form again, its inputs empty, such as "Add another user", wherever the
 * part places it: beside its links in a row, say, rather than under it all as `Answered again` does.
 */
export type AnswerAgainProps = { label: Shown }
export const AnswerAgain = defineBlock<AnswerAgainProps & Styled>('AnswerAgain', false)

/** The name a form's answer goes by, `answer` unless it names its own. */
export const formAnswerName = (node: LayoutNode) => (typeof node.props.answer === 'string' ? node.props.answer : 'answer')

/** Whether `node` is a page's form. */
export const isFormNode = (node: LayoutNode) => !node.custom && node.type === 'Form'
