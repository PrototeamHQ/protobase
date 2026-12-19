import { columnsByPriority, type ColumnTraits, type TableColumn } from '../table-columns'
import { escapeMarkdown } from './markdown'
import { fieldValueText } from './field-value-text'
import type { TextFieldLabels } from './field-labels'

/** A column of a table's text form: its field, its header, the labels of its enum values, its format, and what its priority derives from. */
export type TableTextColumn = ColumnTraits & Omit<TextFieldLabels, 'label'> & { name: string; label: string }

/** What a table shows, for its text form: its columns in the table's order, its records, and in tree mode how deep each sits. */
export type TableText = { columns: TableTextColumn[]; rows: Record<string, unknown>[]; depths?: number[] }

// A list of plain values reads as its items; anything else that holds objects reads as JSON on one line
const holdsObjects = (value: unknown) => typeof value === 'object' && value !== null && !(Array.isArray(value) && value.every((item) => typeof item !== 'object' || item === null))

// A cell is one line, its pipes escaped so they do not end it
const cell = (text: string) => text.replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|')

const cellText = (value: unknown, column: TableTextColumn) => cell(holdsObjects(value) ? escapeMarkdown(JSON.stringify(value)) : fieldValueText(value, column))

const row = (cells: string[]) => `| ${cells.join(' | ')} |`

// A nested row's first cell starts with an em space per level and a turn, which a cell's trimming keeps
const indented = (text: string, depth: number) => (depth === 0 ? text : `${'\u2003'.repeat(depth - 1)}↳ ${text}`)

/**
 * A table as a Markdown table: a header row, a separator row and a row per record, its columns most important first by
 * `columnsByPriority`, with the priorities `given` names; in tree mode a row's first cell is indented by its depth.
 * Empty without columns.
 */
export const tableMarkdown = ({ columns, rows, depths }: TableText, given: TableColumn[] = []): string => {
  if (columns.length === 0) return ''
  const byName = new Map(columns.map((column) => [column.name, column]))
  const priorities = new Map(given.flatMap((column) => (typeof column === 'string' ? [] : [[column.name, column.priority] as const])))
  const ordered = columnsByPriority(
    columns.map(({ name }) => (priorities.has(name) ? { name, priority: priorities.get(name)! } : name)),
    (name) => byName.get(name)!,
  ).map((name) => byName.get(name)!)
  return [
    row(ordered.map((column) => cell(escapeMarkdown(column.label)))),
    row(ordered.map(() => '---')),
    ...rows.map((record, index) => row(ordered.map((column, at) => (at === 0 ? indented(cellText(record[column.name], column), depths?.[index] ?? 0) : cellText(record[column.name], column))))),
  ].join('\n')
}
