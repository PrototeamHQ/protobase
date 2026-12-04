import type { DiffNotes, DiffProps } from '../diff'
import { blocks, code, escapeMarkdown, fenced, list, strong } from './markdown'
import { sourceValue } from './field-forms'
import { itemRecord } from './list-records'
import type { TextForm } from './text-form'

// A patch as a fenced `diff` block, its fence longer than any run of backticks in it so the patch cannot close it;
// `emptyText` when the field is empty, and nothing when the text has no record to read it from. Its notes follow it
// as a list, each where it is, `(old)` for a line of the old file, who wrote it and what it says.

const valueOf = (record: Record<string, unknown>, name: string | undefined) => {
  const value = name === undefined ? undefined : record[name]
  return value === undefined || value === null ? undefined : String(value)
}

const noteText = (notes: DiffNotes, record: Record<string, unknown>) => {
  const side = valueOf(record, notes.side) === 'old' ? ' (old)' : ''
  const author = valueOf(record, notes.author)
  const head = `${code(`${valueOf(record, notes.path) ?? ''}:${valueOf(record, notes.line) ?? ''}`)}${side}${author === undefined ? '' : ` ${strong(escapeMarkdown(author))}`}`
  return `${head}: ${escapeMarkdown(valueOf(record, notes.text) ?? '').replace(/\n/g, '\n  ')}`
}

const Diff: TextForm = ({ node, options, around }) => {
  const { source, emptyText, notes } = node.props as DiffProps
  if (!options.record) return ''
  const value = sourceValue(source, options)
  if (value === undefined || value === null || value === '') return escapeMarkdown(emptyText ?? '')
  const patch = fenced(String(value).replace(/\n$/, ''), 'diff')
  if (!notes || !around) return patch
  return blocks([patch, list(around.map((record) => noteText(notes, itemRecord(record))))])
}

export const diffForms: Record<string, TextForm> = { Diff }
