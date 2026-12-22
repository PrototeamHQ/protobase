import type { ResourceModel } from '@protobase/schema'
import type { LayoutNode } from '../node'
import { timelineFields } from '../check-timeline'
import { pageParamValues } from '../page-params'
import { planReadId, type PlanRead, type ReadPlan } from '../read-plan'
import { plannedRows, runReadPlan, type PlanResult } from '../run-plan'
import { selectOf } from '../select-blocks'
import { columnName, type TableColumn } from '../table-columns'
import { treeFields, treeRows } from '../table-tree'
import { renderText } from './render-text'
import type { TableText } from './table-text'
import type { TextFieldLabels, TextOptions } from './text-form'

export type PageTextOptions = Omit<TextOptions, 'records' | 'tables' | 'planned'> & {
  /** Makes one read of the plan as the reader, such as a list or an `:aggregate` of the API. */
  read: (read: PlanRead) => Promise<PlanResult>
  /** Per resource, its fields' labels and value labels, which its tables' headers and cells read; a field without one reads under its name. */
  labels?: Record<string, Record<string, TextFieldLabels>>
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

type Outcomes = Awaited<ReturnType<typeof runReadPlan>>

// The rows a read gave where its block draws: none when it failed, so the block reads as it does without them
const rowsAt = (outcomes: Outcomes, reads: Map<string, PlanRead>, id: string, record: Record<string, unknown> | undefined, params: Record<string, string>) => {
  const read = reads.get(id)
  const outcome = outcomes.get(id)
  // A read inside the records of another has nothing to give outside one
  if (!read || outcome?.status !== 'fulfilled' || (read.split && !record)) return
  return plannedRows(read, outcome.value.rows, { stack: record ? [{ record }] : [], params })
}

// A table without `resource` has no resource to take labels from, so its columns read under their names; a
// timeline's are its segments' fields, which it reads the latest first and shows the earliest first
const tableOf = (node: LayoutNode, rows: Record<string, unknown>[], labels: PageTextOptions['labels'], model: ResourceModel | undefined): TableText => {
  const own = typeof node.props.resource === 'string' ? labels?.[node.props.resource] : undefined
  const timeline = node.type === 'Timeline'
  const names = timeline ? timelineFields(node) : ((node.props.columns as TableColumn[] | undefined)?.map(columnName) ?? Object.keys(rows[0] ?? {}))
  const columns = names.map((name) => ({ name, label: own?.[name]?.label ?? name, ...(own?.[name]?.valueLabels && { valueLabels: own[name].valueLabels }), ...(own?.[name]?.format && { format: own[name].format }), ...(own?.[name]?.iconLabel !== undefined && { iconLabel: own[name].iconLabel }) }))
  const tree = timeline ? undefined : treeFields(node.props, model)
  if (tree) {
    const nested = treeRows(rows, (row) => row[tree.key], (row) => row[tree.parent])
    return { columns, rows: nested.map(({ row }) => row), depths: nested.map(({ depth }) => depth) }
  }
  return { columns, rows: timeline ? rows.toReversed() : rows }
}

/**
 * A page's text form with the records it shows: every read of `plan`, the page's read plan, starts at once through
 * `read`, and once they are back each data block reads its own read's records, a block inside the records of another
 * those of its record. A read that fails leaves its block as it reads without records.
 */
export const pageText = async (tree: LayoutNode, plan: ReadPlan, { read, labels, ...options }: PageTextOptions): Promise<string> => {
  const params = pageParamValues(tree, options.params)
  // The record around the tree is the page's own, whose key fills `{{@root.…}}`
  const outcomes = await runReadPlan(plan, read, { params, ...(options.record && { root: options.record }) })
  const reads = new Map(plan.reads.map((planned) => [planReadId(planned), planned]))
  // The row a `select` chose is a read of its own; the block's own read gives its other records
  const records: TextOptions['records'] = (node, record, at) =>
    rowsAt(outcomes, reads, selectOf(node) ? planReadId({ block: at, part: 'chosen' }) : at, record, params)
  // A table without `resource` shows the list around it, whose read the list block made
  const tables: TextOptions['tables'] = (node, at, record, around) => {
    if (node.props.resource === undefined) return around && tableOf(node, around.filter(isRecord), labels, undefined)
    const rows = rowsAt(outcomes, reads, at, record, params)
    return rows && tableOf(node, rows, labels, options.models?.[String(node.props.resource)])
  }
  const planned: TextOptions['planned'] = (id, record) => rowsAt(outcomes, reads, id, record, params)
  return renderText(tree, { ...options, ...(labels && { labels }), params, records, tables, planned })
}
