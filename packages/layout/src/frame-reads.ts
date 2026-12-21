import type { FrameRead } from './frame-spec'
import type { BlockReads, LayoutValue } from './node'

export type { FrameRead }

const readName = /^[a-z][A-Za-z0-9_]*$/

// The props of a frame's element that hold one of its reads: the read's own name holds its resource, as a component's
// `resource` prop does, and `<name>.filter` and the like the rest. A JSX prop cannot hold a dot, so none is the app's.
export const frameReadProp = (name: string, part: 'filter' | 'sort' | 'fields' | 'limit' | 'all') => `${name}.${part}`

/** Why `reads` cannot be declared, or `undefined` when they can. */
export const frameReadsProblem = (reads: Record<string, FrameRead>): string | undefined => {
  for (const [name, read] of Object.entries(reads)) {
    if (!readName.test(name)) return `read "${name}" must be a name such as tasks or open_tasks`
    if (typeof read.resource !== 'string' || read.resource.trim() === '') return `read "${name}" names no resource`
    if (read.fields !== undefined && (!Array.isArray(read.fields) || read.fields.length === 0)) return `read "${name}" must list the fields it draws, or leave fields out for all of them`
    if (read.limit !== undefined && (!Number.isInteger(read.limit) || read.limit < 1)) return `read "${name}" must read at least one record`
    if (read.all !== undefined && typeof read.all !== 'boolean') return `read "${name}" all is true or false`
    if (read.all && read.limit !== undefined) return `read "${name}" reads every record with all, so it takes no limit`
    if (read.optional !== undefined && typeof read.optional !== 'boolean') return `read "${name}" optional is true or false`
  }
  return
}

/** The plan's view of a frame's reads: each named by the prop that holds its resource, its read's name. */
export const frameBlockReads = (reads: Record<string, FrameRead>): BlockReads[] =>
  Object.entries(reads).map(([name, read]) => ({
    resource: name,
    ...(read.filter !== undefined && { filter: frameReadProp(name, 'filter') }),
    ...(read.sort !== undefined && { sort: frameReadProp(name, 'sort') }),
    ...(read.fields !== undefined && { fields: frameReadProp(name, 'fields') }),
    ...(read.limit !== undefined && { limit: frameReadProp(name, 'limit') }),
    ...(read.all && { all: frameReadProp(name, 'all') }),
  }))

/** The props of a frame's element that hold its reads. */
export const frameReadProps = (reads: Record<string, FrameRead>): Record<string, LayoutValue> =>
  Object.fromEntries(
    Object.entries(reads).flatMap(([name, read]) => [
      [name, read.resource],
      ...(read.filter !== undefined ? [[frameReadProp(name, 'filter'), read.filter]] : []),
      ...(read.sort !== undefined ? [[frameReadProp(name, 'sort'), read.sort.join(', ')]] : []),
      ...(read.fields !== undefined ? [[frameReadProp(name, 'fields'), read.fields]] : []),
      ...(read.limit !== undefined ? [[frameReadProp(name, 'limit'), read.limit]] : []),
      ...(read.all ? [[frameReadProp(name, 'all'), true]] : []),
    ]),
  )

/** Whether a prop of a frame's element is one of its reads', which the frame gets as rows rather than as a prop. */
export const isFrameReadProp = (reads: readonly string[], prop: string) => reads.includes(prop) || reads.some((name) => prop.startsWith(`${name}.`))
