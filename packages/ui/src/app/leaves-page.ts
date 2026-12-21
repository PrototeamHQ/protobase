/**
 * A guard's watch: the page parameters whose change replaces the content it sits in, such as the row a `select` chose,
 * and `within`, the path its content spans with every path below it, such as a create form's steps under `/tasks/new`.
 */
export type GuardWatch = { params: readonly string[]; within?: string }

const inside = (path: string, within: string) => path === within || path.startsWith(`${within}/`)

// Whether one guard's content goes: another path it does not span, or a change of a parameter it watches
const leaves = (before: URL, after: URL, guard: GuardWatch) => {
  if (before.pathname !== after.pathname && !(guard.within !== undefined && inside(before.pathname, guard.within) && inside(after.pathname, guard.within))) return true
  return guard.params.some((name) => before.searchParams.get(name) !== after.searchParams.get(name))
}

/** Whether going from `from` to `to` leaves what a guard holds: a path it does not span, or a change of a parameter one watches. */
export const leavesPage = (from: string, to: string, guards: Iterable<GuardWatch>) => {
  const before = new URL(from, 'http://local')
  const after = new URL(to, 'http://local')
  const watches = [...guards]
  if (watches.length === 0) return before.pathname !== after.pathname
  return watches.some((guard) => leaves(before, after, guard))
}
