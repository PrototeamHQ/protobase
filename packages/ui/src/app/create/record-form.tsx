import { createContext, useContext, type ReactNode } from 'react'
import type { FieldControl } from '@protobase/layout'
import { useFormStateStore, type FormState } from '../state/form-state-store'
import { StateStoresProvider } from '../state/state-stores'

// The form of the record a page makes or edits, which its blocks draw: a create page's, or a record page's while its
// record is edited. A `FieldInput` draws one field of it, `@form.<field>` reads what a field holds, and a file's or a
// connected site's answer is `@data.<name>`.

/** What a `FieldInput` may say of its field over the view: its own label and help, and how it offers its values. */
export type FieldShown = { label?: string; help?: string; control?: FieldControl; required?: boolean; disabled?: boolean; regenerate?: string; plain?: boolean }

/** An upload under way, or one that failed and was not given up. */
export type UploadState = 'running' | 'failed'

export type RecordForm = {
  /** Each field's value as `@form.<field>` reads it: what the form holds, a chosen record as its key. */
  values: Readonly<Record<string, unknown>>
  /** Each answer a `FileInput` or a `Connect` got, by its name, which `@data.<name>` reads. */
  data: Readonly<Record<string, unknown>>
  /** What is wrong with an answer that is no field's, such as how many it makes, to show under its input; none when nothing is. */
  problemOf?: (name: string) => string | undefined
  /** The fields to put right, which a step that holds one marks: those the last save turned down, and those whose file is not uploaded. */
  refused: ReadonlySet<string>
  /** How many times a create was turned down for its answers, so a form in steps moves to one to put right each time. */
  refusals?: number
  /** One field, labelled, with its field type's editor bound to the form; `null` for a field the form does not have. */
  input: (name: string, shown?: FieldShown) => ReactNode
  /** Keeps an answer under its name. */
  answered: (name: string, answer: unknown) => void
  /** Gives fields the values a file's or a site's answer holds, by field, as a create address gives them. */
  fill: (values: Readonly<Record<string, unknown>>) => void
  /** Refuses a field empty when the form is sent, while it shows and says so; returns how to stop. Only a create form has it. */
  require?: (name: string) => () => void
  /** Shows a field disabled and sends it empty while a `FieldInput` says so; returns how to stop. Only a create form has it. */
  disable?: (name: string) => () => void
  /** How the upload of each field's file goes, while it runs or once it failed, which holds the form. Only a create form has it. */
  uploads?: ReadonlyMap<string, UploadState>
  /** Tells how an upload goes; `undefined` once the file arrived or was given up. */
  onUpload?: (name: string, state: UploadState | undefined) => void
  /** The form's own state, which `@form.valid`, `@form.dirty` and the rest read; a form that sent its record has none. */
  state?: FormState
}

const RecordFormContext = createContext<RecordForm | undefined>(undefined)

const sentState: FormState = { filled: true, answered: true, valid: true, dirty: false, sending: false, failed: false, sent: true, errors: {}, has: {} }

/** Puts the record's form around its blocks, its state where `@form.<state>` reads it. */
export const RecordFormProvider = ({ value, children }: { value: RecordForm; children: ReactNode }) => {
  const stores = useFormStateStore(value.state ?? sentState)
  return (
    <RecordFormContext.Provider value={value}>
      <StateStoresProvider stores={stores}>{children}</StateStoresProvider>
    </RecordFormContext.Provider>
  )
}

/** The form of the record around a block, or `undefined` where no record is made or edited. */
export const useRecordForm = () => useContext(RecordFormContext)
