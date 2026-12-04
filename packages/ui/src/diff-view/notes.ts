import type { DiffLine, SplitRow } from './diff'

/**
 * A note at a line of a patch's file: on the old file's line `line` or the new file's. One without a side or a line,
 * or at a line the patch does not show, is drawn after its file's lines.
 */
export type DiffNote = { side?: 'old' | 'new'; line?: number; author?: string; text: string }

/** The notes at `line`: those on its old side when it was removed or kept, and on its new side when it was added or kept. */
export const notesAt = (notes: readonly DiffNote[], line: DiffLine | undefined, side?: 'old' | 'new') => {
  if (!line) return []
  const onOld = line.kind === 'del' || line.kind === 'ctx'
  const onNew = line.kind === 'add' || line.kind === 'ctx'
  return notes.filter(
    (note) =>
      (side === undefined || note.side === side) &&
      ((note.side === 'old' && onOld && note.line === line.oldNo) || (note.side === 'new' && onNew && note.line === line.newNo)),
  )
}

/** The notes at a side-by-side row: the old line's old side, then the new line's new side. */
export const notesAtRow = (notes: readonly DiffNote[], row: SplitRow) => (row.kind === 'hunk' ? [] : [...notesAt(notes, row.old, 'old'), ...notesAt(notes, row.new, 'new')])

/** The notes no line of `lines` holds. */
export const unplacedNotes = (notes: readonly DiffNote[], lines: readonly DiffLine[]) => {
  const placed = new Set(lines.flatMap((line) => notesAt(notes, line)))
  return notes.filter((note) => !placed.has(note))
}

/** Where a note drawn away from its line is: its file's path and its line, as `src/total.ts:12`. */
export const noteAt = (path: string | undefined, note: DiffNote) => [path, note.line].filter((part) => part !== undefined && part !== '').join(':')
