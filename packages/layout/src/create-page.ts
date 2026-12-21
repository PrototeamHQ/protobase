import type { AppAddress } from '@protobase/schema'
import type { Styled } from './block-props'
import { defineBlock } from './create-node'
import type { LayoutChildren, LayoutNode } from './node'
import type { CountedText } from './counted-text'

// A resource's create form as a tree (`view.createPage(<CreatePage>...</CreatePage>)`): the root holds the form, its
// `FieldInput`s draw the fields by their field types' own editors and `@form.<field>` reads what they hold. `Steps`
// split it over the create address, and `FileInput` and `Connect` fill it from a file or another site.

/** A text, or a `<Trans i18nKey="..." />` in the reader's language. */
type Shown = string | LayoutNode

/** An API function the form reads, with `query` filled where it sits, such as `{ os_type: '{{@form.os_type}}' }`. */
type Query = Record<string, string | number | boolean | null>

/**
 * The create form's root, at `/<resource>/new` only: the heading, Create and Cancel, a failure that belongs to no field,
 * and its children. With no children it draws the default form, the view's sections of the fields a new record takes.
 * `defaults` names an API function read again whenever `defaultsQuery` changes, whose answer, an object by field,
 * fills each field nobody has given yet, such as a generated password; a value the address or the person gave stays.
 */
export type CreatePageProps = {
  title?: Shown
  /** The button that creates; with `{ one, other }`, the text for how many it makes, `#` the number: `{ one: 'Create VM', other: 'Create # VMs' }`. */
  submit?: Shown | CountedText
  /** The title over a failure that belongs to no field, such as "The VM was not created". */
  errorTitle?: Shown
  /** `false` leaves out Cancel, for a form whose page is left by the app's own links. */
  cancel?: boolean
  defaults?: string
  defaultsQuery?: Query
  /**
   * The query parameter of `defaults` that carries a random text the page makes once per visit, so a function that
   * derives what it makes up from it, such as a password or a name's random end, answers the same however often the
   * query changes, until the person asks for a new one.
   */
  defaultsSeed?: string
  /**
   * An API function the form posts its fields to instead of creating the record, such as one that sets an app up: its
   * answer is `@data.<answer>` (`answer` by default), which a `Created` part shows, or `go`, an address or an `https:` URL
   * whose slots read it, follows, in a new tab with `newTab`. A `422` answer's `errors` show under the fields they name.
   */
  call?: string
  answer?: string
  go?: string | Record<string, unknown>
  newTab?: boolean
  /**
   * Keeps what the person gives in the page's address as they give it, each field's value and how many it makes, so a
   * reload or a copied link opens the form as it stood. A sensitive field's value never goes there.
   */
  keepAnswers?: boolean
  /**
   * Sends a field that no `Show` or `Switch` lets show when Create is pressed as empty, `null` or `false` for a boolean,
   * rather than what it held when it was hidden; a field that cannot be empty is left out, so its default applies.
   */
  clearHidden?: boolean
  /**
   * An API function the form posts its answers to as they change, as Create would send them, with how many it makes
   * under its `CreateCount`'s name; its answer's `errors`, a message by field, show under each field once it was given,
   * the rest once Create is pressed, and Create sends nothing while there are any.
   */
  validate?: string
  children?: LayoutChildren
}

/** How a `FieldInput` offers an enum's values or a boolean: `segmented`, side by side in one row, a boolean as Yes and No. */
export type FieldControl = 'segmented'

/**
 * One field of the record the form makes or edits, drawn by its field type's own editor, with the view's label and help
 * unless it gives its own, or by `control` for an enum or a boolean. On a record page's blocks it shows the value, and
 * the editor while the record is edited.
 */
export type FieldInputProps = {
  source: string
  label?: Shown
  help?: Shown
  control?: FieldControl
  /**
   * On a create page, refuses the field empty when Create is pressed, while it shows: always with `true`, or while a
   * condition over the form holds, such as `"@form.os_type = 'windows11'"`.
   */
  required?: boolean | string
  /**
   * On a create page, the fields this one empties when the person changes it, back to what fills them by default, such as
   * a template and the VM a machine copies, which each rule the other out.
   */
  clears?: string[]
  /**
   * On a create page, a condition over the form while which the field is shown disabled and sent empty, `false` for a
   * boolean, such as Secure Boot while the firmware rules it out.
   */
  disabled?: string
  /**
   * On a create page whose `defaults` make the field up, such as a password, a button of this text beside it that asks
   * the function for a new one: it is read with `regenerate` set to the field's name, and a new `defaultsSeed`.
   */
  regenerate?: Shown
  /** A text, a sensitive one too, typed in a plain monospace box, shown as it is and never offered to save, such as a password made up for someone. */
  plain?: boolean
}

/** A titled part of a form, its `FieldInput`s in `columns` (2, the default, beside each other on a wide screen). */
export type SectionProps = { title: Shown; help?: Shown; columns?: 1 | 2; children?: LayoutChildren }

/** The form in steps, one `Step` shown at a time at its own create address, `/<resource>/new/<step>`, the first at `/new`. */
export type StepsProps = { children?: LayoutChildren }

/** One step of `Steps`: `name` is its address, `label` what the step list calls it. */
export type StepProps = { name: string; label: Shown; children?: LayoutChildren }

/**
 * A file someone picks, sent as it is to the API function `function`; its answer is `@data.<name>`, and its children draw
 * with it, to preview what the file holds. On a create page the answer's `values`, an object by field, fill the form's
 * fields. In a page's `Form` the form keeps the file: it reads it again with `query` as that changes, such as for
 * another sheet picked under it, and with `send` posts it once more after the form's call answered.
 */
export type FileInputProps = {
  name: string
  function: string
  label: Shown
  help?: Shown
  accept?: string
  /** In a page's `Form`, the query it reads the file with, its slots filled from the form, such as `{ sheet: '{{@form.sheet}}' }`. */
  query?: Query
  /** In a page's `Form`, holds the form's button until a file is picked and read. */
  required?: boolean
  /**
   * In a page's `Form`, the API function the kept file is posted to, as it is, once the form's call answered: `path` and
   * `query` slots read that answer as `@data.<answer>` and the form, such as `path: '/{{@data.answer.id}}'`. The form
   * then goes on, or says the file was not sent and offers to send it again.
   */
  send?: {
    function: string
    path?: string
    query?: Query
    /** A condition over the call's answer, `@data.<answer>`, while which the file goes, such as `@data.answer.plan_ok = true`; it does not go otherwise. */
    when?: string
    /**
     * How the form ends when the file does not go, in place of offering to send it again: `text`, its slots reading the
     * call's answer as `@data.<answer>` and the form, then what the server said, and a link `link` to `to`, such as
     * `{{@data.answer.name}} is created, but its spreadsheet was not imported` and Open its page.
     */
    failed?: { text: string; link?: string; to?: AppAddress }
  }
  /** In a page's `Form`, `line` says a refused read under it as a line of its own, the server's words alone, in place of what it shows, not in the form's error box. */
  failure?: 'line'
  /** In a page's `Form`, `false` leaves out what it showed of the last file while another read runs, such as the previous sheet's table. */
  keepsPreview?: false
  /** In a page's `Form`, the line while it reads, such as "Reading the file", in place of Protobase's. */
  readingText?: string
  children?: LayoutChildren
}

/**
 * Connects another site, such as an app installed on a code host: the API function `function`, read with `query` and the
 * page's address as `return_to`, answers `{ url }`, an `https:` address opened in a popup. The site sends the person back
 * to `return_to` with what it adds, whose values `@data.<name>` holds, and its children draw once it is connected. In a
 * create page they fill the form too, and a blocked popup opens the site in the page, with the draft in `return_to`; on
 * a record page a blocked popup opens it in the page as well, back to the record; in a page's `Form` too, which keeps
 * its answers but its secrets in the tab, not the address, and starts from them on its return; in a dialog, which
 * leaving the page would close, it asks for the popup to be allowed.
 */
export type ConnectProps = {
  name: string
  function: string
  label: Shown
  help?: Shown
  query?: Query
  /**
   * A condition while which it is connected already, such as `@read.github.value.connected = true`: its children draw
   * at once, under `connectedLabel` and `connectedHelp` on a quieter button, such as "Add an account or repository".
   */
  connected?: string
  connectedLabel?: Shown
  connectedHelp?: Shown
  /** Reads the page again when the person comes back to it from the site's window, which may send nothing back, such as a code host's settings. */
  rereads?: boolean
  /** `line`: a refusal to connect says the server's words alone, as an alert line under its button, in place of a box titled "Not connected". */
  failure?: 'line'
  children?: LayoutChildren
}

/**
 * How many records the form makes at once, from 1 to `max`, the same answers each, in one transaction: `@form.<name>`
 * reads the number, which is 1 while the input is hidden. With more than one, each text field `numbered` names ends in
 * the record's number, `web-1`, `web-2`.
 */
export type CreateCountProps = { name: string; label: Shown; max: number; numbered?: string[]; help?: Shown }

/**
 * What the page shows once its records are made, in place of the form, instead of opening them: its children, in the
 * answer, the first record made or what the form's function answered, so `{{command}}` or a `CodeBlock`'s `source` reads
 * a key of it, and `@form.<field>` what the form sent, so a password typed or made up for the person shows this one
 * time, and a link to each record made. Leaving the page forgets it.
 */
export type CreatedProps = {
  /** The heading, its `{{@form.<field>}}` slots filled; with `{ one, other }`, a text for one record and one for more, `#` the number. */
  title?: Shown | CountedText
  /** A condition over what was sent, `@form.<field>`, while which it shows; else the page opens the records, as without it. */
  when?: string
  /** One button that opens the record made, or the list when it made several, in place of a link to each: `{ one: 'Open the VM', other: 'Open the VMs' }`. */
  open?: Shown | CountedText
  children?: LayoutChildren
}

export const CreatePage = defineBlock<CreatePageProps & Styled>('CreatePage', false)
export const CreateCount = defineBlock<CreateCountProps & Styled>('CreateCount', false)
export const Created = defineBlock<CreatedProps & Styled>('Created', false)
/**
 * One field of the record around it, edited in place and saved at once with that record's ETag, by its field type's
 * editor, with the view's label or `label`, and with `control: 'segmented'` an enum's or a boolean's values side by side:
 * the verdict of the file a `ShownFile` shows, or of each row of a `RecordRepeater`. It follows the field's change rules
 * (`.onChange([...])`), and shows the value alone to a caller who may not change the record.
 */
export type EditFieldProps = { source: string; label?: Shown; control?: FieldControl }
export const EditField = defineBlock<EditFieldProps & Styled>('EditField', false)
export const FieldInput = defineBlock<FieldInputProps & Styled>('FieldInput', false)
export const Section = defineBlock<SectionProps & Styled>('Section', false)
export const Steps = defineBlock<StepsProps & Styled>('Steps', false)
export const Step = defineBlock<StepProps & Styled>('Step', false)
export const FileInput = defineBlock<FileInputProps & Styled>('FileInput', false)
export const Connect = defineBlock<ConnectProps & Styled>('Connect', false)

/** The blocks only a create page takes: its root, its steps, the inputs that fill it from elsewhere, how many it makes and what it shows once made. */
export const createPageOnlyTypes: ReadonlySet<string> = new Set(['CreatePage', 'Steps', 'Step', 'FileInput', 'CreateCount', 'Created'])

/** The blocks whose answer `@data.<name>` reads in a create page. */
export const createPageDataTypes: ReadonlySet<string> = new Set(['FileInput', 'Connect', 'FunctionData'])

/** Why a `FieldInput`'s `control` cannot offer a field of this type, when it cannot: only an enum's values or a boolean go side by side. */
export const fieldControlProblem = (control: unknown, type: string | undefined) =>
  control === undefined || type === undefined || type === 'enum' || type === 'boolean' ? undefined : `control ${String(control)} offers an enum's values or a boolean, and this field is ${type}`

/** Whether `tree` is a create page's root, `CreatePage`. */
export const isCreatePageTree = (tree: LayoutNode) => !tree.custom && tree.type === 'CreatePage'
