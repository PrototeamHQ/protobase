import { createContext, useContext, type ReactNode, type RefObject } from 'react'
import type { PageWidth } from '@protobase/schema'
import type { RecordForm } from '../create/record-form'

/**
 * A record page's state, as its root (`RecordPage`) holds it for the blocks of its tree: the parts of the page drawn
 * from the record, its form and the view, each placed by the block of its name.
 */
export type RecordPageValue = {
  /** The element around the form's fields, which a turned-down save focuses the first field to put right in. */
  fieldsRef: RefObject<HTMLDivElement | null>
  /** Whether the page shows what a list row knows of the record while it loads, which takes no input. */
  preview: boolean
  /** The dialogs of the record's actions, drawn by the root. */
  dialogs: ReactNode
  width: PageWidth | undefined
  /** Save and Cancel while the form shows. */
  formControls: ReactNode
  title: ReactNode
  notices: ReactNode
  /** The main column's items. */
  main: ReactNode
  actions: ReactNode
  /** The Summary card with the sidebar's maps and components. */
  summary: ReactNode
  timestamps: ReactNode
  incoming: ReactNode
  /** The record's form, which a `FieldInput` among the page's blocks draws a field of. */
  form: RecordForm
}

const RecordPageContext = createContext<RecordPageValue | undefined>(undefined)

/** Puts a record page's state around the blocks of its tree. */
export const RecordPageScope = RecordPageContext.Provider

/** The record page around a record page's block. The server places them only inside one, so outside one it throws. */
export const useRecordPageParts = () => {
  const value = useContext(RecordPageContext)
  if (!value) throw new Error("A record page's block draws only inside a RecordPage")
  return value
}
