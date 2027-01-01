import { csvField, csvLine, runsAsFormula } from '../export/csv'
import type { FailedRow } from './run-import'
import { cellText } from './sheet-cell'
import { text as message } from './messages'

// Ends the last header of a file whose texts took an apostrophe, so an import takes them off this file and no other: in
// any other file an apostrophe is what its maker wrote. The same in every language, so a file reads back in any.
const guardMark = " [']"

// Whether the text takes an apostrophe, so no spreadsheet runs it as a formula; a number, such as -5, cannot run and stays
// one. A text that already has apostrophes before a formula takes one more, so taking one off gives back each as it was.
const takesApostrophe = (text: string) => runsAsFormula(text.replace(/^'+/, '')) && !Number.isFinite(Number(text))

/**
 * The rows an import did not write as a CSV file to fix and import again: the file's own columns, then the row's line in
 * the file and why it was not written. Sorted by line, with a byte order mark so spreadsheet programs read it as UTF-8.
 * `withoutApostrophes` reads its cells back as they were.
 */
export const failedRowsCsv = (headers: string[], rows: FailedRow[]) => {
  const lines = [...rows]
    .sort((a, b) => a.line - b.line)
    .map((row) => [...headers.map((_, column) => cellText(row.cells[column] ?? null)), String(row.line), row.problems.join('; ')])
  const guarded = [...headers, ...lines.flat()].some(takesApostrophe)
  const columns = [...headers, message('line'), guarded ? `${message('problemsGuarded')}${guardMark}` : message('problems')]
  const field = (text: string) => csvField(takesApostrophe(text) ? `'${text}` : text)
  return `﻿${[columns, ...lines].map((fields) => csvLine(fields.map(field))).join('')}`
}

/** Reads the cells of a CSV file with these headers: without the apostrophes `failedRowsCsv` added when it wrote the file, else as they are. */
export const withoutApostrophes = (headers: string[]) => (cells: string[]) =>
  headers.at(-1)?.endsWith(guardMark) ? cells.map((cell) => (cell.startsWith("'") && takesApostrophe(cell) ? cell.slice(1) : cell)) : cells
