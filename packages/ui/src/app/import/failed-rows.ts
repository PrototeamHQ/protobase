import { csvField, csvLine, csvTextField } from '../export/csv'
import type { FailedRow } from './run-import'
import { cellText } from './sheet-cell'
import { text as message } from './messages'

// Any text is kept from running as a formula, whoever made the file; a number, such as -5, cannot run and stays one
const field = (text: string) => (Number.isFinite(Number(text)) ? csvField(text) : csvTextField(text))

/**
 * The rows an import did not write as a CSV file to fix and import again: the file's own columns, then the row's line in
 * the file and why it was not written. Sorted by line, with a byte order mark so spreadsheet programs read it as UTF-8.
 */
export const failedRowsCsv = (headers: string[], rows: FailedRow[]) => {
  const lines = [...rows]
    .sort((a, b) => a.line - b.line)
    .map((row) => [...headers.map((_, column) => cellText(row.cells[column] ?? null)), String(row.line), row.problems.join('; ')])
  return `﻿${[[...headers, message('line'), message('problems')], ...lines].map((fields) => csvLine(fields.map(field))).join('')}`
}
