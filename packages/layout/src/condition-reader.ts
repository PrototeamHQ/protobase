import { readerName, readerPrefix, type ReaderValues } from '@protobase/schema'

// `@user.id`, `@user.roles` and `@user.organization_id` in a condition: what the session says of the person reading,
// which the server gives the page in `/meta`, never the page itself.

type Member = { kind: 'member'; path: string[] }
type Compare = { kind: string; right?: unknown; span?: unknown }

const isMember = (node: unknown): node is Member => typeof node === 'object' && node !== null && (node as Member).kind === 'member'

/** Whether a condition's dotted path reads the person reading, `@user.id`, rather than a record or a count. */
export const isReaderPath = (path: string) => path.split('.')[0] === readerPrefix

/** What is wrong with a reader path, such as `@user.email`, which the session does not give; `undefined` for a known one or another path. */
export const readerPathProblem = (path: string): string | undefined =>
  isReaderPath(path) && readerName(path.split('.')) === undefined ? `${path} is nothing the session says: a condition reads @user.id, @user.roles or @user.organization_id` : undefined

/** The values a condition's reader paths read, by path, as the condition evaluator takes them; a visitor has no `@user.id`. */
export const readerConditionValues = (reader: ReaderValues | undefined): Record<string, unknown> => ({
  ...(reader?.id !== undefined && { '@user.id': reader.id }),
  '@user.roles': reader?.roles ?? [],
  ...(reader?.organization_id !== undefined && { '@user.organization_id': reader.organization_id }),
})

const literal = (value: unknown, span: unknown) =>
  typeof value === 'number' ? { kind: 'number', value, raw: String(value), span } : { kind: 'string', value: String(value), span }

// The evaluator reads a name on the right of a comparison as its text, so `assignee_id = @user.id` compares the field
// with the value itself; without one, the comparison holds for nobody, as one with a missing field
const readerCompare = (node: Compare, values: Record<string, unknown>) => {
  const path = (node.right as Member).path.join('.')
  if (!Object.hasOwn(values, path)) return { kind: 'present', left: { kind: 'member', path: [path] }, span: node.span }
  return { ...node, right: literal(values[path], (node.right as { span?: unknown }).span) }
}

/** The condition's tree with each `@user.<name>` on the right of a comparison replaced by its value in `values`. */
export const withReaderValues = (node: unknown, values: Record<string, unknown>): unknown => {
  if (Array.isArray(node)) return node.map((item) => withReaderValues(item, values))
  if (typeof node !== 'object' || node === null) return node
  const compare = node as Compare
  if (compare.kind === 'compare' && isMember(compare.right) && isReaderPath(compare.right.path.join('.'))) return readerCompare(compare, values)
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
