import type { ResourceModel } from '@protobase/schema'
import { isScopeField } from './check-condition'
import { shownFileFields } from './shown-file'
import { isLayoutNode, type LayoutChild, type LayoutNode, type LayoutValue } from './node'
import { blockDrafts, type BlockDrafts } from './plan-block'
import { finalRead, reads, type Draft, type PlanContext, type Rows } from './plan-draft'
import { changesRecord, conditionPaths, readRowRuleFields, readScopeFields, readTextFields } from './plan-fields'
import { pageInputs } from './page-params'
import { pointerOf } from './element-at'
import { newSlots } from './plan-slots'
import type { FunctionRead, ReadPlan, UnplannedBlock } from './read-plan'
import { columnName, type TableColumn } from './table-columns'
import { treeFieldNames } from './table-tree'
import { diffNoteFields, diffNotesOf } from './diff-notes'
import { treeScope } from './form-inputs'
import { actsOnList, childScope, label, propScope, type Scope } from './walk'

export type ReadPlanInput = {
  models: Record<string, ResourceModel>
  /** The resource of the page's own record, on a page that has one (`@root`). */
  root?: string
  /** Each read holds every record it finds, its block's `perPage` or `limit` aside, as a document draws them all. */
  complete?: boolean
  /** The reads around the tree, such as the shell's, that `@data.<name>` reads. */
  data?: readonly string[]
  /** The tree sits in a row no model describes, such as a dialog a page's action opens on a row of a function's answer. */
  item?: boolean
}

const elementsOf = (value: LayoutValue): LayoutNode[] => {
  if (isLayoutNode(value)) return [value]
  return Array.isArray(value) && value.length > 0 && value.every(isLayoutNode) ? value : []
}

// The read holding the record an element pushes: its own, the row its `select` chose, or one of the list around it
const pushedRead = (node: LayoutNode, made: BlockDrafts, scope: Scope, list: Draft | undefined) => {
  if (node.type === 'RecordRepeater' || node.type === 'DataColumn' || node.type === 'ShownFile') return scope.list?.items ? undefined : list
  return made.chosen ?? made.own
}

// A `Table` without `resource` draws the list around it: its columns are that list's fields
const drawList = (node: LayoutNode, list: Draft | undefined) => {
  if (node.custom || node.type !== 'Table' || node.props.resource !== undefined || !list) return
  const columns = node.props.columns as TableColumn[] | undefined
  if (!columns) list.fields = undefined
  for (const column of columns ?? []) reads(list, columnName(column).split('.')[0]!)
  if (columns) for (const name of treeFieldNames(node)) reads(list, name)
  if (node.props.bulk === true) list.etag = true
}

// A `Diff`'s notes are the records of the list around it
const drawNotes = (node: LayoutNode, list: Draft | undefined) => {
  const notes = diffNotesOf(node)
  if (notes && list) for (const name of diffNoteFields(notes)) reads(list, name)
}

const functionRead = (node: LayoutNode, block: string): FunctionRead => ({
  block,
  name: String(node.props.name),
  function: String(node.props.function),
  ...(node.props.query !== undefined && { query: node.props.query as FunctionRead['query'] }),
})

/**
 * The read plan of a page's or a record view's tree: one read per data block, none waiting for another, with the
 * problems that keep a block from being planned and the warnings of reads that may hold fewer records than drawn. A `{{path}}` of a record around a block becomes a `related()` term
 * carrying the read of that record; the fields each read asks for are those drawn in its scope.
 */
export const compileReadPlan = (tree: LayoutNode, { models, root, complete, data, item = false }: ReadPlanInput): { plan: ReadPlan; problems: string[]; warnings: string[] } => {
  const context: PlanContext = { models, params: new Set(pageInputs(tree).keys()), slots: newSlots(), problems: [], warnings: [], ...(complete && { complete }) }
  const drafts: Array<{ draft: Draft; at: string }> = []
  const counts = new Map<string, Draft>()
  const outside: UnplannedBlock[] = []
  const functions: FunctionRead[] = []

  const countsOf = (node: LayoutNode, scope: Scope, pointer: string) => {
    const field = isScopeField({ models, scope, params: context.params })
    for (const name of ['when', 'working']) {
      const when = node.props[name]
      if (node.custom || typeof when !== 'string') continue
      for (const resource of conditionPaths(when, field).counts) {
        const model = models[resource]
        if (model && !counts.has(resource)) counts.set(resource, { block: pointer, part: 'condition', kind: 'count', resource, fields: new Set([model.primaryKey[0]!]), etag: false })
      }
    }
  }

  const visit = (node: LayoutNode, scope: Scope, rows: Rows, list: Draft | undefined, pointer: string, at: string) => {
    if (node.custom && !node.reads) outside.push({ block: pointer, type: node.type })
    if (!node.custom && node.type === 'FunctionData') functions.push(functionRead(node, pointer))
    const made = blockDrafts(node, pointer, scope, rows, context)
    for (const draft of [made.own, made.chosen, ...made.extra]) if (draft) drafts.push({ draft, at })
    readScopeFields(node, scope, rows, context)
    countsOf(node, scope, pointer)
    drawList(node, list)
    // A shown file reads its file, name, detail and what `next` compares from the list's records
    if (list?.fields) for (const name of shownFileFields(node)) list.fields.add(name)
    drawNotes(node, list)
    const nearest = rows.at(-1)
    // An Action in a list runs on each of its records, so the list's read asks for their ETags
    if (actsOnList(node, scope)) {
      if (list) list.etag = true
    } else if (changesRecord(node) && nearest) nearest.etag = true

    const inner = childScope(node, scope)
    const pushed = inner.stack.length > scope.stack.length
    const innerRows = pushed ? [...rows, pushedRead(node, made, scope, list)] : rows
    const innerList = pushed ? undefined : inner.list !== scope.list ? made.own : list
    readRowRuleFields(node, inner, innerRows, context)
    const walk = (child: LayoutChild, childScope: Scope, childRows: Rows, childList: Draft | undefined, childPointer: string, place: string) => {
      // A text child's `{{path}}`s read the records around it, as a prop's do
      if (typeof child !== 'string') visit(child, childScope, childRows, childList, childPointer, place)
      else readTextFields(child, childScope, childRows, context)
    }
    node.children.forEach((child, index) => walk(child, inner, innerRows, innerList, pointerOf(pointer, 'children', index), typeof child === 'string' ? at : `${at} › ${label(child)}`))
    const slot = propScope(node, scope)
    // A graph's `node` draws in each record of its nodes read, a RecordCard's actions in its record
    const slotRead = !node.custom && node.type === 'Graph' ? made.extra.find((draft) => draft.part === 'nodes') : undefined
    const slotted = slot === scope ? { rows, list } : slotRead ? { rows: [...rows, slotRead], list: undefined } : { rows: innerRows, list: innerList }
    for (const [name, value] of Object.entries(node.props)) {
      const elements = elementsOf(value)
      elements.forEach((element, index) => walk(element, slot, slotted.rows, slotted.list, pointerOf(pointer, 'props', name, ...(Array.isArray(value) ? [index] : [])), `${at} ${name}={${label(element)}}`))
    }
    node.fallback?.forEach((child, index) => walk(child, scope, rows, list, pointerOf(pointer, 'fallback', index), typeof child === 'string' ? at : `${at} fallback={${label(child)}}`))
  }

  // The rows go with the scope's stack, one per frame: a dialog on a row of a read starts in that row, which it reads none of
  visit(tree, treeScope(tree, root, data, item), item ? [undefined] : [], undefined, '', label(tree))
  const planned = [...drafts.map(({ draft, at }) => finalRead(draft, context, at)), ...[...counts.values()].map((draft) => finalRead(draft, context, label(tree)))]
  return { plan: { reads: planned, ...(functions.length > 0 && { functions }), outside }, problems: context.problems, warnings: context.warnings }
}
