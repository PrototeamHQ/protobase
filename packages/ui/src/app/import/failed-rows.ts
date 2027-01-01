import { csvField, csvLine, runsAsFormula } from '../export/csv'
import type { FailedRow } from './run-import'
import { cellText } from './sheet-cell'
import { text as message } from './messages'

// Ends the two headers this file adds, the line's and the problems', when its texts took an apostrophe. Of a file
// with both headers an import takes the apostrophes off (`withoutApostrophes`); in any other an apostrophe is what its
// maker wrote.
const guardMark = ' (protobase apostrophes)'

/** The two headers as a file whose texts took an apostrophe has them, in the language of `texts`. */
export const guardedHeaders = (texts: { line: string; problemsGuarded: string }) => [texts.line, texts.problemsGuarded].map((header) => `${header}${guardMark}`)

// A number as a spreadsheet writes it, such as -5, which cannot run as a formula and stays a number. One with a plus or a
// leading zero, such as the phone number +31612345678, is text, which a spreadsheet would rewrite as a number.
const negativeNumber = /^-(0|[1-9]\d*)(\.\d+)?$/

/**
 * Whether the text takes an apostrophe, so no spreadsheet runs it as a formula. A text that already has apostrophes
 * before a formula takes one more, so taking one off gives back each as it was.
 */
export const takesApostrophe = (text: string) => runsAsFormula(text.replace(/^'+/, '')) && !negativeNumber.test(text)

/**
 * The rows an import did not write as a CSV file to fix and import again: the file's own columns, then the row's line in
 * the file and why it was not written. Sorted by line, with a byte order mark so spreadsheet programs read it as UTF-8.
 * `withoutApostrophes` reads its cells back as they were.
 */
export const failedRowsCsv = (headers: string[], rows: FailedRow[]) => {
  const lines = [...rows]
    .sort((a, b) => a.line - b.line)
    .map((row) => [...headers.map((_, column) => cellText(row.cells[column] ?? null)), String(row.line), row.problems.join('; ')])
  const guarded = [headers, ...lines].some((fields) => fields.some(takesApostrophe))
  const added = guarded ? guardedHeaders({ line: message('line'), problemsGuarded: message('problemsGuarded') }) : [message('line'), message('problems')]
  const columns = [...headers, ...added]
  const field = (text: string) => csvField(takesApostrophe(text) ? `'${text}` : text)
  return `﻿${[columns, ...lines].map((fields) => csvLine(fields.map(field))).join('')}`
}
