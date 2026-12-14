import { countedResource, evaluateCondition, parseCondition, planReadId, plannedRows, resolveFieldPath, runReadPlan, scopeValue, type PlanRead, type PlanResult, type ReadPlan, type ValueScope } from '@protobase/layout'
import type { ResourceModel } from '@protobase/schema'
import { parseTemplatePath, withLookups } from '@protobase/schema/internal'
import type { ToolRecords } from '../assistant/records'
import { exactCountLimit } from '../list-service'
import type { Row } from '../types'
import type { DocumentData } from './document-renderer'
import { recordLoader } from './record-loader'

// What a renderer draws one record's document from: its read plan run under the caller's access, every page of each
// list, so a document draws all of its lines, however deep, and its values and conditions read, a path through a
// relation from the record it points at.

type Records = Pick<ToolRecords, 'list' | 'aggregate' | 'get'>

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
  const params = { ...(filter && { filter }), ...(read.orderBy && { order_by: read.orderBy }), ...(read.fields && { fields: read.fields }) }
  const rows: Row[] = []
  let token = ''
  do {
    const page = await records.list(read.resource, { ...params, ...(read.pageSize !== undefined && { page_size: read.pageSize }), ...(token && { page_token: token }) })
    rows.push(...page.items)
    token = page.next_page_token
    // A document's reads hold every record they find, a read inside the records of another too; only one of a single
    // record has a page size
  } while (token !== '' && read.pageSize !== 1)
  return { rows }
}

/** The data a renderer draws `record` of `resource` with, its plan's reads done before it starts. */
export const documentData = async (input: { records: Records; models: Record<string, ResourceModel>; plan: ReadPlan; resource: string; record: Row }): Promise<DocumentData> => {
  const { records, plan, resource, record } = input
  // A path may name a lookup field, as the startup check lets it
  const models = Object.fromEntries(Object.entries(input.models).map(([name, model]) => [name, withLookups(model)]))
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
    const parsed = parseTemplatePath(path)
    if (!parsed || (parsed.kind === 'data' && parsed.variable !== 'root') || parsed.names.length < 2) return scopeValue(scope, path)
    const contexts = [record, ...scope.stack.map((frame) => frame.record)]
    const has = (each: unknown): each is Row => typeof each === 'object' && each !== null && Object.hasOwn(each, parsed.names[0]!)
    // `@root.` reads the document's own record and `this.` the nearest only, a bare name the nearest that has it
    const searched = parsed.kind === 'data' ? [record] : parsed.explicit ? [contexts.at(-1 - parsed.up)] : contexts
    const context = searched.findLast(has)
    const from = context && resources.get(context)
    if (!context || !from) return scopeValue(scope, path)
    const resolved = resolveFieldPath(models, from, parsed.names.join('.'))
    // A path into a JSON field's value reads it as it is
    if (!resolved.ok) return scopeValue(scope, path)
    let at: Row | undefined = context
    for (const step of resolved.steps.slice(0, -1)) {
      at = await loadRecord(step.field.relation!.resource, at[step.field.name])
      if (!at) return
    }
    return at[resolved.steps.at(-1)!.field.name]
  }

  // Above the limit a list gives only the planner's estimate, which may still be below it
  const readCount = async (resource: string) => {
    const page = await records.list(resource, { page_size: 1, count: 'exact' })
    return page.total_size ?? Math.max(page.total_size_estimate ?? 0, exactCountLimit + 1)
  }

  // Read once per drawing, so a condition on every line of a list counts its resource once
  const counts = new Map<string, Promise<number>>()
  const count = (resource: string) => {
    const known = counts.get(resource) ?? readCount(resource)
    counts.set(resource, known)
    return known
  }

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

  return { scope: { stack: [], root: record }, rows, value: pathValue, holds }
}
