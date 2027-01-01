import { checkFilter, createWhere, type FieldModel, type ResourceModel } from '@protobase/schema'
import { actionProblem } from '@protobase/schema/internal'
import { batchEachQuery, listQuery, maxLimit, type Db } from '@protobase/query'
import type { Deps } from './deps'
import { isOver, sameTable } from './encryption/shared-columns'
import { readingAccess, readScope } from './read-scope'
import type { Entry } from './registry'
import type { RequestAccess } from './request-access'
import { exposeRow } from './rows'
import { outsideTenant } from './tenant'
import type { Row, Session } from './types'
import { fail, type FieldError } from './validate-body'

const where = createWhere()

/** The records a picker offers: those of `resource` the caller may do `can` on, in each organization with their role there. */
export type Picks = { resource: string; can: string }

// A key in the one spelling the database gives it back in: a uuid is taken in any case, and stored in lower case.
const spelled = (entry: Entry, key: unknown) => (entry.keyTypes[0] === 'uuid' ? String(key).toLowerCase() : String(key))

const pickedFrom = (deps: Deps, resource: string) => {
  const entry = deps.registry.find(resource)
  if (!entry) throw new Error(`Records are picked from "${resource}", which the app does not have`)
  return entry
}

/**
 * Those of `keys` that such a picker does not offer the caller, asked of the same list the picker reads: a record they
 * may not read or do it on, one there is none of, and what is no key of the resource at all. A write that is in a
 * transaction asks in it (`trx`), so it may pick a record the same transaction made.
 */
export const notOffered = async (deps: Deps, session: Session, { resource, can }: Picks, keys: readonly unknown[], trx?: Db): Promise<unknown[]> => {
  if (keys.length === 0) return []
  const entry = pickedFrom(deps, resource)
  const access = await readingAccess(deps, entry, session, can)
  if (!access.resolved.operations.list || outsideTenant(entry, access.session, access.resolved)) return [...keys]
  const key = access.full.primaryKey[0]!
  const model = { ...access.model, fields: { ...access.model.fields, [key]: { ...access.model.fields[key]!, filterable: true } } }
  const isKey = (value: unknown): value is string | number => (typeof value === 'string' || typeof value === 'number') && checkFilter(model, where.eq(key, value)).ok
  const asked = [...new Set(keys)].filter(isKey)
  const offered = new Set<string>()
  for (let start = 0; start < asked.length; start += maxLimit) {
    const filter = checkFilter(model, where.in(key, asked.slice(start, start + maxLimit)))
    if (!filter.ok) throw new Error(`Keys of "${resource}" do not make a filter: ${filter.errors[0]!.message}`)
    const read = (db: Db) => listQuery(db, model, { filter: filter.filter, columns: [key], limit: maxLimit }, readScope(access))
    const page = trx ? await read(trx) : await batchEachQuery(deps.db, { readOnly: true, timeoutMs: deps.statementTimeoutMs }, read)
    for (const row of page.rows) offered.add(spelled(entry, exposeRow(model, row)[key]))
  }
  return keys.filter((value) => !isKey(value) || !offered.has(spelled(entry, value)))
}

/** What is wrong with picking records of `target` by `can`; undefined when nothing is. */
export const picksProblem = (target: ResourceModel | undefined, { resource, can }: Picks) => {
  if (!target) return `the app has no resource "${resource}"`
  if (target.primaryKey.length !== 1) return `"${resource}" has a key of several fields, which a picker cannot name`
  return actionProblem(target, can)
}

// Another field that writes the relation's column, of any resource over the table, takes the records its picks leave out.
const unpicked = (models: readonly ResourceModel[], model: ResourceModel, { name, column, relation }: FieldModel) =>
  models.filter((other) => sameTable(model, other)).flatMap((other) =>
    Object.values(other.fields)
      .filter((field) => !(other === model && field.name === name) && !field.readOnly && [column, ...relation!.columns].some((over) => isOver(field, over)))
      .filter((field) => field.relation?.resource !== relation!.resource || field.relation.picks?.can !== relation!.picks!.can)
      .map((field) => `"${field.name}" of "${other.name}" writes its column too: give it the same .picks(), make it .readOnly(), or leave it out`))[0]

/**
 * Refuses at startup a relation whose `.picks()` names what no role can be allowed on the records it picks, or whose
 * column another field writes without them.
 */
export const checkRelationPicks = (models: readonly ResourceModel[]) => {
  for (const model of models) {
    for (const field of Object.values(model.fields)) {
      const { name, relation } = field
      if (!relation?.picks) continue
      const problem = picksProblem(models.find((target) => target.name === relation.resource), { resource: relation.resource, can: relation.picks.can }) ?? unpicked(models, model, field)
      if (problem) throw new Error(`The field "${name}" of "${model.name}" has .picks(), but ${problem}`)
    }
  }
}

/**
 * Refuses a validated create or update body that picks a record its relation's `.picks()` does not offer the caller. A
 * record the stored one (`current`) already points at stays, offered or not.
 */
export const checkPicks = async (access: RequestAccess, values: Row, current?: Row, trx?: Db): Promise<Row> => {
  const isSet = (value: unknown) => value !== undefined && value !== null
  const picked = Object.values(access.full.fields).filter(({ name, relation }) => {
    if (!relation?.picks || !isSet(values[name])) return false
    const entry = pickedFrom(access.deps, relation.resource)
    return !isSet(current?.[name]) || spelled(entry, current![name]) !== spelled(entry, values[name])
  })
  const errors: FieldError[] = []
  for (const { name, relation } of picked) {
    const picks = { resource: relation!.resource, can: relation!.picks!.can }
    const refused = await notOffered(access.deps, access.session, picks, [values[name]], trx)
    if (refused.length > 0) errors.push({ field: name, code: 'invalid-value', message: `You can't pick ${values[name]}: choose one of the records the field offers` })
  }
  if (errors.length > 0) throw fail(errors)
  return values
}
