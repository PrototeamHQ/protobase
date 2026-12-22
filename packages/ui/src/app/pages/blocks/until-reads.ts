import type { Query, QueryCache } from '@tanstack/react-query'
import { countedResource, parseCondition } from '@protobase/layout'
import { keys, readsResource } from '../../../data/query-keys'
import type { FunctionAround } from '../functions-around'
import { frameFor, type LayoutRecord, type ScopeFrame } from '../record-scope'

/** What a condition reads of the server: its reads by their keys, the page's function reads by name, and records whose read is not known by its key. */
export type UntilReads = { queryKeys: Array<readonly unknown[]>; names: string[]; records: LayoutRecord[] }

const isField = (stack: readonly ScopeFrame[]) => (name: string) => stack.some((frame) => ('item' in frame ? typeof frame.item === 'object' && frame.item !== null && Object.hasOwn(frame.item, name) : Object.hasOwn(frame.model.fields, name)))

/**
 * The reads a `Refresh`'s `until` waits for, from where it sits: the read of each `@data.<name>` and `@read.<name>`, of
 * the record a field path starts at, with what follows its relations, and of each count. A key of a function read's
 * answer waits for the function reads around it; the address, the session and a form's answers for none.
 */
export const untilReads = (until: string, stack: readonly ScopeFrame[], around: readonly FunctionAround[]): UntilReads => {
  const found: UntilReads = { queryKeys: [], names: [], records: [] }
  const parsed = parseCondition(until)
  for (const path of parsed.ok ? parsed.paths : []) {
    const [variable, name = ''] = path.split('.')
    if (variable === '@data' || variable === '@read') {
      const nearest = variable === '@data' ? around.findLast((read) => read.name === name) : undefined
      if (nearest) found.queryKeys.push(nearest.queryKey)
      else found.names.push(name)
      continue
    }
    const counted = countedResource(path, isField(stack))
    if (counted !== undefined) {
      found.queryKeys.push(keys.count(counted, ''))
      continue
    }
    const at = frameFor(stack, path)
    if (!at) continue
    if ('item' in at) {
      found.queryKeys.push(...around.map((read) => read.queryKey))
      continue
    }
    found.queryKeys.push(keys.pathValue(at.frame.model.name, at.frame.key, at.path))
    found.records.push(at.frame)
  }
  return found
}

/** The queries of what a condition reads that the page draws from, a named read's key given by `keyOf`; a record whose own read is not known waits for each read of its resource. */
export const untilQueries = (cache: QueryCache, { queryKeys, names, records }: UntilReads, keyOf: (name: string) => readonly unknown[] | undefined): Query[] => {
  const at = (queryKey: readonly unknown[]) => cache.find({ queryKey, exact: true, type: 'active' })
  const known = [...queryKeys, ...names.map(keyOf)].flatMap((key) => (key && at(key)) ?? [])
  const ofRecords = records.flatMap(({ model, key, queryKey }) => {
    const own = at(queryKey ?? keys.record(model.name, key))
    return own ? [own] : cache.findAll({ type: 'active', predicate: (query) => readsResource(query.queryKey, new Set([model.name])) })
  })
  return [...known, ...ofRecords]
}
