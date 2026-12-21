import { countedResource, evaluateCondition, isStatePath, parseCondition } from '@protobase/layout'
import type { ResourceModel } from '@protobase/schema'
import { HttpProblem } from '../../problem'
import type { ToolContext } from '../tools'

/**
 * What a read answers, or nothing when the caller may not make it, the record is gone or the read is refused as asked,
 * so the screen reads without that part and keeps what the caller may read.
 */
export const unlessRefused = async <T>(read: Promise<T>): Promise<T | undefined> => {
  try {
    return await read
  } catch (error) {
    if (error instanceof HttpProblem && (error.status === 400 || error.status === 403 || error.status === 404)) return undefined
    throw error
  }
}

// The value at a path of the record, followed through relations to the records they point at, each read as the caller
// reads it; a field they may not read is not in the record read, so it is no value
const pathValue = async (context: ToolContext, models: readonly ResourceModel[], model: ResourceModel, record: Record<string, unknown>, path: string) => {
  const names = path.split('.')
  let current = record
  let at = model
  for (const name of names.slice(0, -1)) {
    const target = models.find((entry) => entry.name === at.fields[name]?.relation?.resource)
    const key = current[name]
    if (!target || key === undefined || key === null) return undefined
    const read = await unlessRefused(context.records.get(target.name, String(key)))
    if (!read) return undefined
    current = read.record
    at = target
  }
  return current[names.at(-1)!]
}

/**
 * Whether a record condition holds for the record read, as the record page evaluates it: from the record's own values,
 * those of the records its relations point at, and counts of the resources it names (`tickets.count`). The browser's
 * own state, such as `@form`, is no value here.
 */
export const conditionHolds = async (context: ToolContext, models: readonly ResourceModel[], model: ResourceModel, record: Record<string, unknown>, when: string) => {
  const condition = parseCondition(when)
  if (!condition.ok) return false
  const values: Record<string, unknown> = {}
  for (const path of condition.paths) {
    if (isStatePath(path)) continue
    const counted = countedResource(path, (name) => Object.hasOwn(model.fields, name))
    if (counted === undefined) {
      values[path] = await pathValue(context, models, model, record, path)
      continue
    }
    // A resource the caller cannot list counts as none, as the page counts it
    const page = await unlessRefused(context.records.list(counted, { page_size: 1, count: 'exact' }))
    values[path] = page?.total_size ?? page?.total_size_estimate ?? 0
  }
  return evaluateCondition(condition, values)
}
