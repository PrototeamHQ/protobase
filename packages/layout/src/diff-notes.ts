import type { ResourceModel } from '@protobase/schema'
import type { LayoutNode, LayoutValue } from './node'
import type { Scope } from './walk'

// A Diff's notes are the records of the list around it, such as a ReferenceManyField of review comments, each drawn
// under the line of the patch it names: its file's path, its line's number, and on which side of the patch that line is.

/** The fields of the records of the list around a `Diff` that each note reads. */
export type DiffNotes = {
  /** The field holding the file's path, as the patch names it without `a/` or `b/`. */
  path: string
  /** The field holding the line's number in its file. */
  line: string
  /** The field holding `old` for a line of the old file, `new` for one of the new file; without it, every line is the new file's. */
  side?: string
  /** The field holding who wrote the note. */
  author?: string
  /** The field holding the note's text. */
  text: string
}

const required = ['path', 'line', 'text']
const optional = ['side', 'author']
const lineTypes = ['integer', 'bigint']

const isObject = (value: LayoutValue): value is Record<string, LayoutValue> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** Whether a prop is a `notes` object: `path`, `line` and `text` field names, and `side` and `author` when given. */
export const isDiffNotes = (value: LayoutValue) =>
  isObject(value) &&
  required.every((name) => typeof value[name] === 'string') &&
  optional.every((name) => value[name] === undefined || typeof value[name] === 'string') &&
  Object.keys(value).every((name) => required.includes(name) || optional.includes(name))

/** The notes a `Diff` draws, or none. */
export const diffNotesOf = (node: LayoutNode) => (!node.custom && node.type === 'Diff' && node.props.notes !== undefined ? (node.props.notes as unknown as DiffNotes) : undefined)

/** The fields a `Diff`'s notes read of each record of the list around it. */
export const diffNoteFields = (notes: DiffNotes) => [notes.path, notes.line, ...(notes.side === undefined ? [] : [notes.side]), ...(notes.author === undefined ? [] : [notes.author]), notes.text]

/** Where a `Diff` with notes may sit: in a list of records, whose records are its notes. */
export const diffNotesPlaceProblems = (node: LayoutNode, scope: Scope): string[] => {
  if (!diffNotesOf(node)) return []
  if (!scope.list) return ['"notes" are the records of the list around it: put it inside a ReferenceManyField or ReferenceArrayField']
  return scope.list.items ? ['"notes" are records of a resource, and the items of an ArrayField have none; put it inside a ReferenceManyField or ReferenceArrayField'] : []
}

/** What a `Diff`'s notes name that the records of the list around it do not have, or cannot be shown. */
export const diffNotesProblems = (notes: DiffNotes, model: ResourceModel): string[] =>
  Object.entries(notes).flatMap(([prop, name]) => {
    const field = Object.hasOwn(model.fields, name) ? model.fields[name] : undefined
    if (!field) return [`notes: unknown field "${name}" on ${model.name}`]
    if (field.sensitive) return [`notes: "${name}" is sensitive, so a note cannot show its value`]
    if (prop === 'line' && !lineTypes.includes(field.type)) return [`notes: "${name}" is ${field.type}; a note's line is a whole number field`]
    return []
  })

/** A `Diff` without its notes when the caller cannot read every field they name. */
export const pruneDiffNotes = (node: LayoutNode, model: ResourceModel | undefined): LayoutNode => {
  const notes = diffNotesOf(node)
  if (!notes || (model && diffNoteFields(notes).every((name) => Object.hasOwn(model.fields, name)))) return node
  return { ...node, props: Object.fromEntries(Object.entries(node.props).filter(([name]) => name !== 'notes')) }
}
