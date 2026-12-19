import type { FilterExpr, Literal, ReaderFilter, ReaderName, Span } from '../model'

/** What the session says of the person reading: their key, their roles and the organization they work in, each absent when there is none. */
export type ReaderValues = {
  /** The person's key; absent for a visitor who is not signed in. */
  id?: string | number
  /** The roles they act with. */
  roles: readonly string[]
  /** The organization the request works in, with organizations on. */
  organization_id?: string | number
  /**
   * The facts the app's session facts work out from the session, by name, such as `{ guest: true }`, which a condition
   * reads as `@session.guest`; a fact without a value for this session is absent.
   */
  facts?: Readonly<Record<string, SessionFactValue>>
}

/** A value a session fact works out: text, a number or a boolean. */
export type SessionFactValue = string | number | boolean

/** The prefix of the facts a condition reads of the reader's session, `@session.guest`. */
export const sessionPrefix = '@session'

/** The names `@user.<name>` may take, in a filter and in a condition. */
export const readerNames: readonly ReaderName[] = ['id', 'roles', 'organization_id']

/** The prefix of what a filter or a condition reads of the person reading, `@user.id`. */
export const readerPrefix = '@user'

/** The name `path` reads of the person reading, `id` for `['@user', 'id']`; `undefined` for any other path, an unknown `@user.<name>` included. */
export const readerName = (path: readonly string[]): ReaderName | undefined => {
  const [prefix, name, ...rest] = path
  return prefix === readerPrefix && rest.length === 0 && (readerNames as readonly string[]).includes(name ?? '') ? (name as ReaderName) : undefined
}

/** A reader whose every value is set, for checking a filter or a condition that names one before anyone reads it. */
export const sampleReader: ReaderValues = { id: 'sample', roles: ['sample'], organization_id: 'sample' }

const literal = (value: string | number, span: Span): Literal =>
  typeof value === 'number' ? { kind: 'number', value, raw: String(value), span } : { kind: 'string', value, span }

// A comparison with nothing, such as a visitor's `@user.id`, holds for no record, as a missing field never compares
const none = (span: Span): FilterExpr => ({ kind: 'or', args: [], span })

const filled = (node: ReaderFilter, reader: ReaderValues): FilterExpr => {
  const { field, span } = node
  if (node.op === 'in') return reader.roles.length === 0 ? none(span) : { kind: 'in', field, values: reader.roles.map((role) => literal(role, span)), span }
  const value = node.name === 'roles' ? undefined : reader[node.name]
  return value === undefined ? none(span) : { kind: 'compare', op: node.op, field, value: literal(value, span), span }
}

/**
 * The filter with each `@user.<name>` it compares a field with replaced by what `reader` says, as a written value: only
 * the server fills it, from the session, so no request can claim to be someone else. Run it before `checkFilter`.
 */
export const fillReader = (node: FilterExpr, reader: ReaderValues): FilterExpr => {
  switch (node.kind) {
    case 'and':
    case 'or':
      return { ...node, args: node.args.map((arg) => fillReader(arg, reader)) }
    case 'not':
      return { ...node, arg: fillReader(node.arg, reader) }
    case 'related':
      return node.filter ? { ...node, filter: fillReader(node.filter, reader) } : node
    case 'reader':
      return filled(node, reader)
    default:
      return node
  }
}
