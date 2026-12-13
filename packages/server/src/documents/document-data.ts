import { countedResource, evaluateCondition, parseCondition, planReadId, plannedRows, resolveFieldPath, runReadPlan, scopeValue, type PlanRead, type PlanResult, type ReadPlan, type ValueScope } from '@protobase/layout'
import type { ResourceModel } from '@protobase/schema'
import type { ToolRecords } from '../assistant/records'
import type { Row } from '../types'
import type { DocumentData } from './document-renderer'
import { recordLoader } from './record-loader'

// What a renderer draws one record's document from: its read plan run under the caller's access, every page of a list
// of the document's own record, so a document draws all of its lines, and its conditions decided, a path through a relation reading the record
// it points at.

type Records = Pick<ToolRecords, 'list' | 'aggregate'>

// Every page of a list, or a count, or an aggregate's groups as records `{ value, count }`
const readAll = async (records: Records, read: PlanRead): Promise<PlanResult> => {
  const filter = read.filter || undefined
  if (read.kind === 'aggregate') {
    const result = await records.aggregate(read.resource, { group_by: read.groupBy![0]!, ...(filter && { filter }), ...(read.pageSize !== undefined && { limit: read.pageSize }) })
    return { rows: result.groups.map(({ value, count }) => ({ value, count })) }
  }
  if (read.kind === 'count') {
    const page = await records.list(read.resource, { ...(filter && { filter }), page_size: 1, count: 'exact', ...(read.fields && { fields: read.fields }) })
    return { rows: [], total: page.total_size ?? page.total_size_estimate }
  }
  const params = { ...(filter && { filter }), ...(read.orderBy && { order_by: read.orderBy }), ...(read.fields && { fields: read.fields }), ...(read.limitPer && { limit_per: `${read.limitPer.field}:${read.limitPer.count}` }) }
  const rows: Row[] = []
  let token = ''
  do {
    const page = await records.list(read.resource, { ...params, ...(read.pageSize !== undefined && { page_size: read.pageSize }), ...(token && { page_token: token }) })
    rows.push(...page.items)
    // A read inside the records of another holds each one's rows in one page, as a page's does
    token = read.split || read.limitPer ? '' : page.next_page_token
  } while (token !== '')
  return { rows }
}

/** The data a renderer draws `record` of `resource` with, its plan's reads done before it starts. */
export const documentData = async (input: { records: Records; models: Record<string, ResourceModel>; plan: ReadPlan; resource: string; record: Row }): Promise<DocumentData> => {
  const { records, models, plan, resource, record } = input
  const results = await runReadPlan(plan, (read) => readAll(records, read), { root: record })
  const reads = new Map(plan.reads.map((read) => [planReadId(read), read]))
  // The resource of every record the document draws, so a condition knows which relations its fields are
  const resources = new WeakMap<object, string>([[record, resource]])
  const loadRecord = recordLoader(records, models)

  const rows = (pointer: string, scope: ValueScope) => {
    const read = reads.get(pointer)
    if (!read) return []
    const result = results.get(pointer)!
    if (result.status === 'rejected') throw result.reason
    const found = plannedRows(read, result.value.rows, scope)
    for (const row of found) resources.set(row, read.resource)
    return found
  }

  // The value of `path` where `scope` is, reading through the relations its names go through
  const pathValue = async (path: string, scope: ValueScope): Promise<unknown> => {
    const [first, ...rest] = path.split('.')
    const context = [record, ...scope.stack.map((frame) => frame.record)].findLast((each): each is Row => typeof each === 'object' && each !== null && Object.hasOwn(each, first!))
    const from = context && resources.get(context)
    if (rest.length === 0 || !context || !from) return scopeValue(scope, path)
    const resolved = resolveFieldPath(models, from, path)
    // A path into a JSON field's value reads it as it is
    if (!resolved.ok) return scopeValue(scope, path)
    let at: Row | undefined = context
    for (const step of resolved.steps.slice(0, -1)) {
      at = await loadRecord(step.field.relation!.resource, at[step.field.name])
      if (!at) return
    }
    return at[resolved.steps.at(-1)!.field.name]
  }

  const count = async (resource: string) => (await records.list(resource, { page_size: 1, count: 'exact' })).total_size ?? 0

  const holds = async (when: string, scope: ValueScope) => {
    const parsed = parseCondition(when)
    if (!parsed.ok) return false
    const isField = (name: string) => [record, ...scope.stack.map((frame) => frame.record)].some((each) => typeof each === 'object' && each !== null && Object.hasOwn(each, name))
    const values = await Promise.all(parsed.paths.map(async (path) => {
      const counted = countedResource(path, isField)
      return [path, counted === undefined ? await pathValue(path, scope) : await count(counted)] as const
    }))
    return evaluateCondition(parsed, Object.fromEntries(values))
  }

  return { scope: { stack: [], root: record }, rows, holds }
}
