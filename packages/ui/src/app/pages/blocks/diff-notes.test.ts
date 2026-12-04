import { describe, expect, it } from 'vitest'
import { noteOf, notesByFile } from './diff-notes'

const notes = { path: 'file', line: 'at_line', side: 'side', author: 'author', text: 'body' }

describe('noteOf', () => {
  it('reads a record by the fields its notes name', () => {
    expect(noteOf(notes, { file: 'a.ts', at_line: 3, side: 'old', author: 'Ada', body: 'Why?' })).toEqual({ path: 'a.ts', side: 'old', line: 3, author: 'Ada', text: 'Why?' })
  })

  it('puts every note on the new side when no side field is named', () => {
    expect(noteOf({ path: 'file', line: 'at_line', text: 'body' }, { file: 'a.ts', at_line: 3, body: 'Why?' })).toEqual({ path: 'a.ts', side: 'new', line: 3, text: 'Why?' })
  })

  it('leaves out what the record does not say, without guessing a side or a line', () => {
    expect(noteOf(notes, { file: null, at_line: null, side: 'left', author: null, body: null })).toEqual({ text: '' })
  })
})

describe('notesByFile', () => {
  it('gives each file its notes, and keeps those of files the patch does not hold', () => {
    const files = [
      { path: 'a.ts', lines: [] },
      { path: 'b.ts', lines: [] },
    ]
    const onA = { path: 'a.ts', side: 'new' as const, line: 1, text: 'a' }
    const onC = { path: 'c.ts', side: 'new' as const, line: 1, text: 'c' }
    expect(notesByFile(files, [onA, onC])).toEqual({ files: [[onA], []], others: [onC] })
  })
})
