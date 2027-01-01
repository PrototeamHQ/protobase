import { text } from './messages'

export { cellText, isEmptyCell, isSheetDate, isSheetJson, type SheetCell, type SheetDate, type SheetJson, type SheetRow } from '@protobase/schema/internal'

/** A column's letters as a spreadsheet names it: 0 is A, 27 is AB. */
export const columnLetters = (index: number): string => (index < 26 ? String.fromCharCode(65 + index) : columnLetters(Math.floor(index / 26) - 1) + columnLetters(index % 26))

/** How the import names a column: its header, or "Column C" when the header cell is empty. */
export const columnName = (headers: string[], index: number) => (headers[index]?.trim() ? headers[index]! : text('column', { letters: columnLetters(index) }))
