import type { BlockReads, LayoutValue } from './node'

/**
 * One read a frame declares: records of `resource`, with its filter (AIP-160) and sort (AIP-132 entries), the fields
 * the frame draws and how many it reads at most. The host reads them with the page and passes the rows in; the frame
 * itself never fetches.
 */
export type FrameRead = { resource: string; filter?: string; sort?: string[]; fields?: string[]; limit?: number }

const readName = /^[a-z][A-Za-z0-9_]*$/

// The props of a frame's element that hold one of its reads: the read's own name holds its resource, as a component's
// `resource` prop does, and `<name>.filter` and the like the rest. A JSX prop cannot hold a dot, so none is the app's.
const propOf = (name: string, part: 'filter' | 'sort' | 'fields' | 'limit') => `${name}.${part}`

/** Why `reads` cannot be declared, or `undefined` when they can. */
export const frameReadsProblem = (reads: Record<string, FrameRead>): string | undefined => {
  for (const [name, read] of Object.entries(reads)) {
    if (!readName.test(name)) return `read "${name}" must be a name such as tasks or open_tasks`
    if (typeof read.resource !== 'string' || read.resource.trim() === '') return `read "${name}" names no resource`
    if (read.fields !== undefined && (!Array.isArray(read.fields) || read.fields.length === 0)) return `read "${name}" must list the fields it draws, or leave fields out for all of them`
    if (read.limit !== undefined && (!Number.isInteger(read.limit) || read.limit < 1)) return `read "${name}" must read at least one record`
  }
  return
}

/** The plan's view of a frame's reads: each named by the prop that holds its resource, its read's name. */
export const frameBlockReads = (reads: Record<string, FrameRead>): BlockReads[] =>
  Object.entries(reads).map(([name, read]) => ({
    resource: name,
    ...(read.filter !== undefined && { filter: propOf(name, 'filter') }),
    ...(read.sort !== undefined && { sort: propOf(name, 'sort') }),
    ...(read.fields !== undefined && { fields: propOf(name, 'fields') }),
    ...(read.limit !== undefined && { limit: propOf(name, 'limit') }),
  }))

/** The props of a frame's element that hold its reads. */
export const frameReadProps = (reads: Record<string, FrameRead>): Record<string, LayoutValue> =>
  Object.fromEntries(
    Object.entries(reads).flatMap(([name, read]) => [
      [name, read.resource],
      ...(read.filter !== undefined ? [[propOf(name, 'filter'), read.filter]] : []),
      ...(read.sort !== undefined ? [[propOf(name, 'sort'), read.sort.join(', ')]] : []),
      ...(read.fields !== undefined ? [[propOf(name, 'fields'), read.fields]] : []),
      ...(read.limit !== undefined ? [[propOf(name, 'limit'), read.limit]] : []),
    ]),
  )

/** Whether a prop of a frame's element is one of its reads', which the frame gets as rows rather than as a prop. */
export const isFrameReadProp = (reads: readonly string[], prop: string) => reads.includes(prop) || reads.some((name) => prop.startsWith(`${name}.`))
