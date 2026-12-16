import type { ResourceModel } from '@protobase/schema'
import { parseTemplatePath, templatePlaceholders } from '@protobase/schema/internal'
import type { Findings, PageCheckInput } from './check-page'
import { conditionPaths } from './plan-fields'
import { isLayoutNode, type LayoutChild, type LayoutNode, type LayoutValue } from './node'
import { pruneRecordBlocks, recordBlocksFindings } from './record-blocks'
import type { CallerAccess } from './prune-page'
import { walkTree } from './walk'

// A sidebar row's block tree (`nav.recent.row`) is drawn inside the row's link, once per record of the sidebar's own
// list read, with that record as `@root`. So it holds only blocks that fit on one line of a link, and reads only the
// record's own stored fields, which that list read selects: nothing it draws reads anything else.

/** The blocks a sidebar row may hold. */
export const navRowBlocks: ReadonlySet<string> = new Set(['Field', 'Show', 'Text', 'Row'])

const strings = (value: LayoutValue | undefined): string[] => {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (typeof value === 'object' && value !== null && !isLayoutNode(value)) return Object.values(value).flatMap(strings)
  return []
}

// The paths an element reads, each as written: its field, its condition's and its texts' placeholders.
const pathsOf = (node: LayoutNode, isField: (name: string) => boolean) => {
  const { when, source, ...rest } = node.props
  const condition = typeof when === 'string' ? conditionPaths(when, isField) : undefined
  return [
    ...(node.type === 'Field' && typeof source === 'string' ? [source] : []),
    ...(condition ? [...condition.paths, ...condition.stored] : []),
    ...[...strings(rest as LayoutValue), ...node.children.filter((child) => typeof child === 'string')].flatMap(templatePlaceholders),
  ]
}

// The record's field a path names, when it names one of its own: `status`, `this.status` or `@root.status`.
const ownName = (path: string) => {
  const parsed = parseTemplatePath(path)
  if (!parsed || parsed.names.length !== 1) return
  if (parsed.kind === 'data') return parsed.variable === 'root' ? parsed.names[0] : undefined
  return parsed.up === 0 ? parsed.names[0] : undefined
}

const counts = (node: LayoutNode, isField: (name: string) => boolean) => (typeof node.props.when === 'string' ? conditionPaths(node.props.when, isField).counts : [])

/** What keeps a tree from drawing in a sidebar row of `model`'s records: a block that does not fit one, or a read beyond the record's own fields. */
const rowProblems = (tree: LayoutNode, model: ResourceModel) => {
  const isField = (name: string) => Object.hasOwn(model.fields, name)
  const problems: string[] = []
  walkTree(tree, (node, { path }) => {
    if (node.custom || !navRowBlocks.has(node.type)) {
      problems.push(`${path}: <${node.type}> does not fit a sidebar row, which holds only ${[...navRowBlocks].map((name) => `<${name}>`).join(', ')} and text`)
      return
    }
    for (const counted of counts(node, isField)) problems.push(`${path}: a row reads only its record's own fields, so it cannot count "${counted}"`)
    for (const written of pathsOf(node, isField)) {
      const name = ownName(written)
      if (name === undefined) problems.push(`${path}: a row reads only its record's own fields, and "${written}" is none`)
      else if (model.fields[name]?.type === 'relation') problems.push(`${path}: a row reads only its record's own fields, and "${name}" points at another record, whose title takes another read`)
      else if (model.fields[name]?.lookup) problems.push(`${path}: a row reads only its record's own fields, and "${name}" is a lookup, which reads a linked record`)
    }
  })
  return problems
}

/** What is wrong with a sidebar row's tree for the records of `resource`, and the names in it a nearer record shadows. */
export const navRowFindings = (tree: LayoutNode, resource: string, input: PageCheckInput): Findings => {
  const model = input.models[resource]
  if (!model) return { problems: [`"${resource}" is not a resource`], warnings: [] }
  const own = rowProblems(tree, model)
  if (own.length > 0) return { problems: own, warnings: [] }
  return recordBlocksFindings(tree, resource, input)
}

/** The fields of `model` a sidebar row's tree reads, which the sidebar's list read selects for it. */
export const navRowFields = (tree: LayoutNode, model: ResourceModel): string[] => {
  const isField = (name: string) => Object.hasOwn(model.fields, name)
  const names = new Set<string>()
  walkTree(tree, (node) => {
    for (const written of pathsOf(node, isField)) {
      const name = ownName(written)
      if (name !== undefined && isField(name)) names.add(name)
    }
  })
  return [...names]
}

// The tree without the `<Row>`s and `<Show>`s left with nothing in them, a `<Show>`'s `fallback` counting as content;
// `undefined` when nothing is left.
const withoutEmpty = (node: LayoutNode): LayoutNode | undefined => {
  const children = node.children.flatMap((child): LayoutChild[] => {
    if (typeof child === 'string') return [child]
    const kept = withoutEmpty(child)
    return kept ? [kept] : []
  })
  const props = Object.fromEntries(
    Object.entries(node.props).flatMap(([name, value]): Array<[string, LayoutValue]> => {
      if (!isLayoutNode(value) && !(Array.isArray(value) && value.length > 0 && value.every(isLayoutNode))) return [[name, value]]
      const kept = (Array.isArray(value) ? value : [value]).flatMap((element) => withoutEmpty(element) ?? [])
      if (kept.length === 0) return []
      return [[name, Array.isArray(value) ? kept : kept[0]!]]
    }),
  )
  const fallback = props.fallback !== undefined && props.fallback !== ''
  if ((node.type === 'Row' || (node.type === 'Show' && !fallback)) && children.length === 0) return
  return { ...node, props, children }
}

/** A sidebar row's tree as one caller may see it, without containers left empty; `undefined` when nothing of it is left. */
export const pruneNavRow = (tree: LayoutNode, resource: string, access: CallerAccess): LayoutNode | undefined => {
  const pruned = pruneRecordBlocks(tree, resource, access)?.tree
  return pruned && withoutEmpty(pruned)
}
