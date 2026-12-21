import { readerName, readerPrefix, sessionPrefix, type ReaderValues } from '@protobase/schema'

// `@user.id`, `@user.roles` and `@user.organization_id` in a condition: what the session says of the person reading,
// and `@session.<name>`, a fact the app's session facts work out from the session, such as `@session.guest`. The
// server gives them the page in `/meta`, never the page itself.

type Member = { kind: 'member'; path: string[] }
type Compare = { kind: string; op?: string; left?: unknown; right?: unknown; span?: unknown }

const isMember = (node: unknown): node is Member => typeof node === 'object' && node !== null && (node as Member).kind === 'member'

/**
 * Whether a condition's dotted path reads the person reading, `@user.id`, or a fact of their session, `@session.guest`,
 * rather than a record or a count.
 */
export const isReaderPath = (path: string) => {
  const prefix = path.split('.')[0]
  return prefix === readerPrefix || prefix === sessionPrefix
}

const factName = /^[a-z][a-z0-9_]*$/

/** The session fact a path names, `guest` for `@session.guest`; `undefined` for any other path. */
export const sessionFactOf = (path: string): string | undefined => {
  const [prefix, name, ...rest] = path.split('.')
  return prefix === sessionPrefix && rest.length === 0 && name !== undefined && factName.test(name) ? name : undefined
}

/**
 * What is wrong with a reader path, such as `@user.email`, which the session does not give, or `@session.Guest`, which
 * is no fact's name; `undefined` for a known one or another path. Whether the app declares the fact is checked as it starts.
 */
export const readerPathProblem = (path: string): string | undefined => {
  const [prefix] = path.split('.')
  if (prefix === sessionPrefix) return sessionFactOf(path) === undefined ? `${path} is no session fact: a condition reads @session.<name>, a name in lowercase words joined by _` : undefined
  return prefix === readerPrefix && readerName(path.split('.')) === undefined ? `${path} is nothing the session says: a condition reads @user.id, @user.roles or @user.organization_id` : undefined
}

/**
 * The values a condition's reader paths read, by path, as the condition evaluator takes them; a visitor has no
 * `@user.id`, and a fact without a value for the session is absent, so a comparison with it holds for nobody.
 */
export const readerConditionValues = (reader: ReaderValues | undefined): Record<string, unknown> => ({
  ...(reader?.id !== undefined && { '@user.id': reader.id }),
  '@user.roles': reader?.roles ?? [],
  ...(reader?.organization_id !== undefined && { '@user.organization_id': reader.organization_id }),
  ...Object.fromEntries(Object.entries(reader?.facts ?? {}).map(([name, value]) => [`${sessionPrefix}.${name}`, value])),
})

const literal = (value: unknown, span: unknown) =>
  typeof value === 'number' ? { kind: 'number', value, raw: String(value), span } : { kind: 'string', value: String(value), span }

// The evaluator reads a name on the right of a comparison as its text, so `assignee_id = @user.id` compares the field
// with the value itself, and so does any other path of the scope there, `id = @root.workspace_id` or `@form.to =
// @form.from`; without one, the comparison holds for nobody, as one with a missing field
const readerCompare = (node: Compare, values: Record<string, unknown>) => {
  const path = (node.right as Member).path.join('.')
  if (!Object.hasOwn(values, path)) return { kind: 'present', left: { kind: 'member', path: [path] }, span: node.span }
  return { ...node, right: literal(values[path], (node.right as { span?: unknown }).span) }
}

/** Whether a name on the right of a comparison is a path of the scope, `@user.id` or `@root.workspace_id`, rather than text. */
export const isRightPath = (path: string) => path.startsWith('@')

// A scope path among `in()`'s values as its value; one without a value is a text no field holds, so it matches nothing
const inValue = (arg: unknown, values: Record<string, unknown>) => {
  if (!isMember(arg) || !isRightPath(arg.path.join('.'))) return arg
  const path = arg.path.join('.')
  return Object.hasOwn(values, path) ? literal(values[path], (arg as { span?: unknown }).span) : { kind: 'string', value: '\u0000', span: (arg as { span?: unknown }).span }
}

/**
 * The condition's tree with each scope path, `@user.<name>` or `@root.<field>`, on the right of a comparison or of a
 * `:`, as `member_ids:@user.id`, and among `in()`'s values, replaced by its value in `values`.
 */
export const withReaderValues = (node: unknown, values: Record<string, unknown>): unknown => {
  if (Array.isArray(node)) return node.map((item) => withReaderValues(item, values))
  if (typeof node !== 'object' || node === null) return node
  const compare = node as Compare
  if ((compare.kind === 'compare' || compare.kind === 'has') && isMember(compare.right) && isRightPath(compare.right.path.join('.'))) return readerCompare(compare, values)
  const call = node as { kind?: string; name?: string; args?: unknown[] }
  if (call.kind === 'call' && call.name === 'in' && call.args) return { ...call, args: call.args.map((arg, at) => (at === 0 ? arg : inValue(arg, values))) }
  return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, withReaderValues(value, values)]))
}

const readerMember = (node: unknown) => isMember(node) && isReaderPath(node.path.join('.'))

/**
 * The reader paths a condition holds where no value of theirs fits: `@user.roles`, a list, on the right of a
 * comparison, `status = @user.roles`, and any among the values of `in()`, which takes written values only.
 */
export const misplacedReaderPaths = (node: unknown): string[] => {
  if (Array.isArray(node)) return node.flatMap(misplacedReaderPaths)
  if (typeof node !== 'object' || node === null) return []
  const own = node as Compare & { name?: string; args?: unknown[] }
  if (own.kind === 'compare' && isMember(own.right) && own.right.path.join('.') === `${readerPrefix}.roles`) return [`${readerPrefix}.roles`]
  if (own.kind === 'call' && own.name === 'in') return (own.args ?? []).slice(1).filter(readerMember).map((arg) => (arg as Member).path.join('.'))
  return Object.values(node).flatMap(misplacedReaderPaths)
}

/**
 * The comparisons of a scope path with a bare name, `@user.id = assignee_id`, as `{ left, right }`: the name is read
 * as text, so where it is a field of the record the comparison holds for nobody. A text value, `@form.plan = free`, is
 * the same shape, which only the record's fields tell apart.
 */
export const scopeComparisons = (node: unknown): Array<{ left: string; op: string; right: string }> => {
  if (Array.isArray(node)) return node.flatMap(scopeComparisons)
  if (typeof node !== 'object' || node === null) return []
  const own = node as Compare
  const compares = own.kind === 'compare' || own.kind === 'has'
  if (compares && isMember(own.left) && isRightPath(own.left.path.join('.')) && isMember(own.right) && !isRightPath(own.right.path.join('.'))) return [{ left: own.left.path.join('.'), op: own.kind === 'has' ? ':' : (own.op ?? '='), right: own.right.path.join('.') }]
  return Object.values(node).flatMap(scopeComparisons)
}

// The same comparison with its sides swapped
const swapped: Readonly<Record<string, string>> = { '=': '=', '!=': '!=', '<': '>', '>': '<', '<=': '>=', '>=': '<=' }

/**
 * What every condition check says of a scope path compared with a bare name (`scopeComparisons`), its advice in the
 * condition's own operator: `null` is no value, so whether there is one is asked with `:*`; a field of the record
 * or a key of the item around it (`isField`) goes first; any other name is a text, which is quoted. A scope path the
 * place does not read (`reads`) is the caller's to name, as no order of the two sides holds there. Gives each name it
 * spoke of, which the caller checks no further.
 */
export const scopeComparisonProblems = (ast: unknown, isField: (name: string) => boolean, reads: (path: string) => boolean = () => true) => {
  const compared = scopeComparisons(ast)
  const problems = compared.filter(({ left }) => reads(left)).map(({ left, op, right }) => {
    if (right === 'null') return `"when" compares ${left} with null, which is no value; ask whether it holds one with ${op === '!=' ? `${left}:*` : `NOT ${left}:*`}`
    const field = isField(right)
    if (field && swapped[op]) return `"when" compares ${left} with the text "${right}", not the field ${right}; write the field first, as ${right} ${swapped[op]} ${left}, or quote the text, as ${left} ${op} '${right}'`
    if (field) return `"when" compares ${left} with the text "${right}", not the field ${right}; quote the text, as ${left} ${op} '${right}'`
    return `"when" compares ${left} with "${right}", which is no field; quote a text value, as ${left} ${op} '${right}'`
  })
  return { problems, named: new Set(compared.map(({ right }) => right)) }
}

