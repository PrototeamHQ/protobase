import { checkFilter, createWhere } from '@protobase/schema'
import { batchEachQuery, listQuery, maxLimit } from '@protobase/query'
import type { Deps } from './deps'
import { readingAccess, readScope } from './read-scope'
import { exposeRow } from './rows'
import { outsideTenant } from './tenant'
import type { Session } from './types'

const where = createWhere()

/** The records a picker offers: those of `resource` the caller may do `can` on, in each organization with their role there. */
export type Picks = { resource: string; can: string }

/**
 * Those of `keys` that such a picker does not offer the caller, asked of the same list the picker reads: a record they
 * may not read or do it on, one there is none of, and what is no key of the resource at all.
 */
export const notOffered = async (deps: Deps, session: Session, { resource, can }: Picks, keys: readonly (string | number)[]): Promise<(string | number)[]> => {
  const entry = deps.registry.find(resource)
  if (!entry) throw new Error(`Records are picked from "${resource}", which the app does not have`)
  const access = await readingAccess(deps, entry, session, can)
  if (!access.resolved.operations.list || (outsideTenant(entry, session, access.resolved) && !access.session.everyOrganization)) return [...keys]
  const key = access.full.primaryKey[0]!
  const model = { ...access.model, fields: { ...access.model.fields, [key]: { ...access.model.fields[key]!, filterable: true } } }
  const asked = [...new Set(keys)].flatMap((value) => (checkFilter(model, where.eq(key, value)).ok ? [value] : []))
  const offered = new Set<string>()
  for (let start = 0; start < asked.length; start += maxLimit) {
    const filter = checkFilter(model, where.in(key, asked.slice(start, start + maxLimit)))
    if (!filter.ok) throw new Error(`Keys of "${resource}" do not make a filter: ${filter.errors[0]!.message}`)
    const page = await batchEachQuery(deps.db, { readOnly: true, timeoutMs: deps.statementTimeoutMs }, (trx) =>
      listQuery(trx, model, { filter: filter.filter, columns: [key], limit: maxLimit }, readScope(access)))
    for (const row of page.rows) offered.add(String(exposeRow(model, row)[key]))
  }
  return keys.filter((value) => !offered.has(String(value)))
}
