import type { ResourceModel } from '@protobase/schema'
import type { Findings, PageCheckInput } from './check-page'
import type { LayoutNode } from './node'
import { ownName, ownTreeCounts, ownTreeFields, ownTreePaths, withoutEmpty } from './own-record-tree'
import { pruneRecordBlocks, recordBlocksFindings } from './record-blocks'
import type { CallerAccess } from './prune-page'
import { walkTree } from './walk'

// A sidebar row's block tree (`nav.recent.row`) is drawn inside the row's link, once per record of the sidebar's own
// list read, with that record as `@root`. So it holds only blocks that fit on one line of a link, and reads only the
// record's own stored fields, which that list read selects: nothing it draws reads anything else.

/** The blocks a sidebar row may hold. */
export const navRowBlocks: ReadonlySet<string> = new Set(['Field', 'Show', 'Text', 'Row'])

/** What keeps a tree from drawing in a sidebar row of `model`'s records: a block that does not fit one, or a read beyond the record's own fields. */
const rowProblems = (tree: LayoutNode, model: ResourceModel) => {
  const isField = (name: string) => Object.hasOwn(model.fields, name)
  const problems: string[] = []
  walkTree(tree, (node, { path }) => {
    if (node.custom || !navRowBlocks.has(node.type)) {
      problems.push(`${path}: <${node.type}> does not fit a sidebar row, which holds only ${[...navRowBlocks].map((name) => `<${name}>`).join(', ')} and text`)
      return
    }
    for (const counted of ownTreeCounts(node, isField)) problems.push(`${path}: a row reads only its record's own fields, so it cannot count "${counted}"`)
    for (const written of ownTreePaths(node, isField)) {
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
export const navRowFields = (tree: LayoutNode, model: ResourceModel): string[] => ownTreeFields(tree, model)

const rowContainers: ReadonlySet<string> = new Set(['Row'])

/** A sidebar row's tree as one caller may see it, without containers left empty; `undefined` when nothing of it is left. */
export const pruneNavRow = (tree: LayoutNode, resource: string, access: CallerAccess): LayoutNode | undefined => {
  const pruned = pruneRecordBlocks(tree, resource, access)?.tree
  return pruned && withoutEmpty(pruned, rowContainers)
}
