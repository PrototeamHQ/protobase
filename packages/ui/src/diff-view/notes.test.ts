import { describe, expect, it } from 'vitest'
import { parseDiff, splitRows } from './diff'
import { noteAt, notesAt, notesAtRow, unplacedNotes, type DiffNote } from './notes'

const lines = parseDiff(' keep\n-old\n+new', 10)
const onKeptOld: DiffNote = { side: 'old', line: 10, text: 'kept, old side' }
const onKeptNew: DiffNote = { side: 'new', line: 10, text: 'kept, new side' }
const onRemoved: DiffNote = { side: 'old', line: 11, text: 'removed' }
const onAdded: DiffNote = { side: 'new', line: 11, text: 'added' }
const elsewhere: DiffNote = { side: 'new', line: 40, text: 'not in the patch' }
const sideless: DiffNote = { line: 10, text: 'no side' }
const notes = [onKeptOld, onKeptNew, onRemoved, onAdded, elsewhere, sideless]

describe('notesAt', () => {
  it('puts a note on the line of its side, a kept line holding both', () => {
    expect(notesAt(notes, lines[0])).toEqual([onKeptOld, onKeptNew])
    expect(notesAt(notes, lines[1])).toEqual([onRemoved])
    expect(notesAt(notes, lines[2])).toEqual([onAdded])
  })

  it('keeps to one side when asked', () => {
    expect(notesAt(notes, lines[0], 'new')).toEqual([onKeptNew])
  })
})

describe('notesAtRow', () => {
  it('holds a row old side first, a kept line once', () => {
    const rows = splitRows(lines)
    expect(rows.map((row) => notesAtRow(notes, row))).toEqual([
      [onKeptOld, onKeptNew],
      [onRemoved, onAdded],
    ])
  })
})

describe('unplacedNotes', () => {
  it('leaves the notes at no line of the patch, and those without a side', () => {
    expect(unplacedNotes(notes, lines)).toEqual([elsewhere, sideless])
  })
})

describe('noteAt', () => {
  it('names the file and the line, either alone when the other is missing', () => {
    expect(noteAt('src/total.ts', onAdded)).toBe('src/total.ts:11')
    expect(noteAt(undefined, onAdded)).toBe('11')
    expect(noteAt('src/total.ts', { text: 'no line' })).toBe('src/total.ts')
  })
})
