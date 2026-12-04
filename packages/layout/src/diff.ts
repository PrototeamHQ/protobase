import { defineBlock } from './create-node'
import type { DiffNotes } from './diff-notes'
import type { InlineFieldProps } from './inline-fields'

export type { DiffNotes } from './diff-notes'

/**
 * A unified patch the record holds in a text field, as `diff -u` or `git diff` writes it: one column on a phone, old
 * and new side by side on wider screens. Text that is no patch shows as it is.
 */
export type DiffProps = InlineFieldProps & {
  /** Inside a list of records, such as a `ReferenceManyField` of review comments: each record a note drawn under the line it names. */
  notes?: DiffNotes
}

export const Diff = defineBlock<DiffProps>('Diff', false)
