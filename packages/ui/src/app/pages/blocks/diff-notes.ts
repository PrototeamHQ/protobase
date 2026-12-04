import type { DiffNotes } from '@protobase/layout'
import type { DiffNote } from '../../../diff-view/notes'
import type { PatchFile } from '../../../diff-view/patch'

// A Diff's notes are the records of the list around it, each read by the fields its `notes` prop names.

/** A record's note with the path of the file it is in. */
export type PathNote = DiffNote & { path?: string }

const textOf = (value: unknown) => (value === undefined || value === null ? undefined : String(value))

// `old` and `new` are the sides a note names; another value names none, so the note stands after its file's lines
const sideOf = (value: unknown) => (value === 'old' || value === 'new' ? value : undefined)

/** A record as a note: its side `new` when `notes` names no side field, and no line unless its line is a whole number. */
export const noteOf = (notes: DiffNotes, record: Record<string, unknown>): PathNote => {
  const line = record[notes.line]
  const author = notes.author === undefined ? undefined : textOf(record[notes.author])
  const side = notes.side === undefined ? 'new' : sideOf(record[notes.side])
  const path = textOf(record[notes.path])
  return {
    ...(path !== undefined && { path }),
    ...(side !== undefined && { side }),
    ...(typeof line === 'number' && Number.isInteger(line) && { line }),
    ...(author !== undefined && { author }),
    text: textOf(record[notes.text]) ?? '',
  }
}

/** The notes of each file of a patch, and those of a file it does not hold. */
export const notesByFile = (files: readonly PatchFile[], notes: readonly PathNote[]) => ({
  files: files.map((file) => notes.filter((note) => note.path === file.path)),
  others: notes.filter((note) => !files.some((file) => file.path === note.path)),
})
