import type { Arg, Call, Expr as Generic, Operand } from 'aip-parsers/filter'
import type { FieldPath, FilterError, FilterExpr, FilterValue, Literal, Span } from '../model'
import { filterError } from './errors'
import { functions } from './profile'
import { readerName, readerPrefix } from './reader'

/**
 * `rows` holds, by where each starts, the `{{name}}` templates of a lookup's filter, which `parseFilter` reads as the
 * text `"{name}"` of the same length: a value compared with a field reads the record's field `name`.
 */
export type Lowering = { errors: FilterError[]; rows?: ReadonlyMap<number, string> }

const rowAt = (l: Lowering, node: Arg) => (node.kind === 'string' ? l.rows?.get(node.span.start) : undefined)

// A template anywhere but the value of a comparison would be read as its own text
const misplacedRow = (l: Lowering, node: Arg) => {
  const name = rowAt(l, node)
  if (name === undefined) return false
  l.errors.push(filterError('unsupported', `{{${name}}} can only be compared with a field`, `Write a comparison such as status = {{${name}}}`, node.span))
  return true
}

const unsupported = (l: Lowering, message: string, hint: string, span: Span) => {
  l.errors.push(filterError('unsupported', message, hint, span))
  return undefined
}

const isReader = (node: Arg): node is Extract<Operand, { kind: 'member' }> => node.kind === 'member' && node.path[0] === readerPrefix

// `@user.<name>` is only what the session says of the person reading, compared with a field as `field = @user.id` or
// `in(field, @user.roles)`; anywhere else it would be read as its own text
const misplacedReader = (l: Lowering, node: Arg) => {
  if (!isReader(node)) return false
  const name = readerName(node.path)
  if (name === undefined) unsupported(l, `${node.path.join('.')} is nothing the session says`, 'Write @user.id, @user.roles or @user.organization_id', node.span)
  else unsupported(l, `@user.${name} can only be compared with a field`, name === 'roles' ? 'Write in(field, @user.roles)' : `Write field = @user.${name}`, node.span)
  return true
}

// `field <op> @user.id`: the field compared with the session's value, which the server fills in
const readerCompare = (l: Lowering, node: Extract<Generic, { kind: 'compare' }>, field: FieldPath): FilterExpr | undefined => {
  const right = node.right as Extract<Operand, { kind: 'member' }>
  const name = readerName(right.path)
  if (name === undefined) {
    misplacedReader(l, right)
    return
  }
  if (name === 'roles') return unsupported(l, '@user.roles is a list of roles', 'Write in(field, @user.roles)', right.span)
  return { kind: 'reader', op: node.op, field, name, span: node.span }
}

const fieldOf = (l: Lowering, node: Operand): FieldPath | undefined =>
  node.kind === 'member'
    ? { kind: 'field', path: node.path, span: node.span }
    : unsupported(l, 'Only fields can be compared', 'Put a field name on the left, for example total > 100', node.span)

// Bare words on the right are text; now() with an optional duration offset is a NowValue.
const valueOf = (l: Lowering, node: Operand): FilterValue | undefined => {
  switch (node.kind) {
    case 'member':
      return { kind: 'string', value: node.path.join('.'), span: node.span }
    case 'call':
      if (node.name === 'now' && node.args.length === 0) return { kind: 'now', span: node.span }
      return unsupported(l, `${node.name}() cannot be used as a value`, 'Only now() is a value function', node.span)
    case 'binary': {
      const left = node.left
      const isNow = left.kind === 'call' && left.name === 'now' && left.args.length === 0
      if (isNow && node.right.kind === 'duration') {
        return { kind: 'now', offset: { sign: node.op, duration: node.right }, span: node.span }
      }
      return unsupported(l, 'Arithmetic is only supported as now() +/- duration', 'Write now() - 30d', node.span)
    }
    default: {
      const row = rowAt(l, node)
      return row === undefined ? node : { kind: 'row', field: row, span: node.span }
    }
  }
}

const literalOf = (l: Lowering, node: Arg): Literal | undefined => {
  if (misplacedRow(l, node) || misplacedReader(l, node)) return undefined
  const value = 'kind' in node && ['member', 'call', 'binary'].includes(node.kind) ? undefined : (node as Literal)
  if (value) return value
  if (node.kind === 'member') return { kind: 'string', value: node.path.join('.'), span: node.span }
  return unsupported(l, 'Expected a literal value', 'Use strings, numbers, true/false, durations or timestamps', node.span)
}

const wordOf = (node: Operand) => {
  switch (node.kind) {
    case 'member':
      return node.path.join('.')
    case 'string':
    case 'timestamp':
      return node.kind === 'string' ? node.value : node.value
    case 'number':
      return node.raw
    case 'boolean':
      return String(node.value)
    case 'duration':
      return `${node.amount}${node.unit}`
    default:
      return ''
  }
}

// The subfilter is a group in parentheses, or a function call alone in them, as `related(...)` is when it nests. A bare
// value would lower to nothing and drop the whole filter without an error.
const isSubfilter = (arg: Arg): arg is Generic => ['sequence', 'and', 'or', 'not', 'compare', 'has', 'present', 'global', 'call'].includes(arg.kind)

// After the optional subfilter come the parent read's page, in a list's order: `"order_by"`, a positive whole `limit`
// and `"page_token"`, each needing the one before it.
const pageOf = (args: Arg[]) => {
  const [orderBy, limit, pageToken, ...extra] = args
  if (extra.length > 0) return undefined
  if (orderBy && orderBy.kind !== 'string') return undefined
  if (limit && (limit.kind !== 'number' || !Number.isSafeInteger(limit.value) || limit.value < 1)) return undefined
  if (pageToken && pageToken.kind !== 'string') return undefined
  return {
    ...(orderBy?.kind === 'string' && { orderBy: orderBy.value }),
    ...(limit?.kind === 'number' && { limit: limit.value }),
    ...(pageToken?.kind === 'string' && { pageToken: pageToken.value }),
  }
}

const lowerRelated = (l: Lowering, node: Call, field: FieldPath | undefined, bad: (usage: string) => undefined): FilterExpr | undefined => {
  const [, target, ...rest] = node.args
  const usage = 'related(field, resource.field, (filter), "order_by", limit, "page_token"), each after the field optional'
  if (!field || target?.kind !== 'member' || target.path.length !== 2) return bad(usage)
  const subfilter = rest[0] && isSubfilter(rest[0]) ? rest[0] : undefined
  const page = pageOf(subfilter ? rest.slice(1) : rest)
  if (!page) return bad(usage)
  const related = { kind: 'related', field, resource: target.path[0]!, key: target.path[1]!, ...page, span: node.span } as const
  if (!subfilter) return related
  const filter = lower(l, subfilter)
  return filter && { ...related, filter }
}

const lowerCall = (l: Lowering, node: Call): FilterExpr | undefined => {
  const [first, second, ...rest] = node.args
  const field = first?.kind === 'member' ? fieldOf(l, first) : undefined
  const string = (arg: Arg | undefined) => (arg?.kind === 'string' && !misplacedRow(l, arg) ? arg.value : undefined)
  const bad = (usage: string) => {
    l.errors.push(filterError('invalid-arguments', `Invalid arguments to ${node.name}()`, `Usage: ${usage}`, node.span))
    return undefined
  }
  switch (node.name) {
    case 'in': {
      const [only, ...others] = node.args.slice(1)
      if (field && only && others.length === 0 && isReader(only) && readerName(only.path) === 'roles') return { kind: 'reader', op: 'in', field, name: 'roles', span: node.span }
      const values = node.args.slice(1).map((arg) => literalOf(l, arg))
      if (!field || values.length === 0) return bad('in(field, value1, value2, ...)')
      return values.every((v) => v) ? { kind: 'in', field, values: values as Literal[], span: node.span } : undefined
    }
    case 'search':
      return string(first) !== undefined && !second ? { kind: 'search', text: string(first)!, span: node.span } : bad('search("text")')
    case 'similar':
      return field && string(second) !== undefined && rest.length === 0 ? { kind: 'similar', field, text: string(second)!, span: node.span } : bad('similar(field, "text")')
    case 'regex':
      return field && string(second) !== undefined && rest.length === 0 ? { kind: 'regex', field, pattern: string(second)!, span: node.span } : bad('regex(field, "pattern")')
    case 'isNull':
      return field && !second ? { kind: 'isNull', field, span: node.span } : bad('isNull(field)')
    case 'related':
      return lowerRelated(l, node, field, bad)
    default:
      l.errors.push(filterError('unknown-function', `Unknown function "${node.name}"`, `Available functions: ${Object.keys(functions).join(', ')}`, node.span))
      return undefined
  }
}

const all = (items: (FilterExpr | undefined)[]) => (items.every((item) => item) ? (items as FilterExpr[]) : undefined)

/** Lowers a generic AIP-160 expression to Protobase's filter shape; unsupported constructs become errors. */
export const lower = (l: Lowering, node: Generic): FilterExpr | undefined => {
  switch (node.kind) {
    case 'sequence':
    case 'and':
    case 'or': {
      const args = all(node.args.map((arg) => lower(l, arg)))
      return args && { kind: node.kind === 'or' ? 'or' : 'and', args, span: node.span }
    }
    case 'not': {
      const arg = lower(l, node.arg)
      return arg && { kind: 'not', arg, span: node.span }
    }
    case 'compare': {
      const field = fieldOf(l, node.left)
      if (field && isReader(node.right)) return readerCompare(l, node, field)
      const value = valueOf(l, node.right)
      return field && value && { kind: 'compare', op: node.op, field, value, span: node.span }
    }
    case 'has': {
      const field = fieldOf(l, node.left)
      const value = literalOf(l, node.right)
      return field && value && { kind: 'has', field, value, span: node.span }
    }
    case 'present': {
      const field = fieldOf(l, node.left)
      return field && { kind: 'present', field, span: node.span }
    }
    case 'global':
      return misplacedRow(l, node.value) || misplacedReader(l, node.value) ? undefined : { kind: 'search', text: wordOf(node.value), span: node.span }
    case 'call':
      return lowerCall(l, node)
  }
}
