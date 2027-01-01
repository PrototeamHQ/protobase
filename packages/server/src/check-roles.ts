import { anonymousRole, checkFilter, type FilterExpr, type RoleLimit } from '@protobase/schema'
import { mapRelated, relatedTerms } from '@protobase/schema/internal'
import type { Entry, Registry } from './registry'
import { relatedFields } from './role-related'
import { trusted } from './trusted-model'

// What is wrong with a role's filter on a resource, each `related()` term checked against the resource it reads. Like an
// access rule's filter, it may use columns that are not filterable, but no encrypted one (ciphertext).
const filterProblem = (registry: Registry, entry: Entry, filter: FilterExpr): string | undefined => {
  const problems: string[] = []
  const rest = mapRelated(filter, (term) => {
    const fields = relatedFields(entry, registry.find, term)
    const problem = typeof fields === 'string' ? fields : term.filter && filterProblem(registry, fields.target, term.filter)
    if (problem) problems.push(problem)
    return { kind: 'present', field: term.field, span: term.span }
  })
  if (problems.length > 0) return problems[0]
  const checked = checkFilter(trusted(entry.model), rest, { reader: 'sample' })
  return checked.ok ? undefined : checked.errors[0]!.message
}

/**
 * Stops startup on a role's limit that does not fit its resource: fields or a filter for a name that is not a resource,
 * a field it does not have, a filter it cannot check, or an anonymous capability that reads a tenant-scoped resource,
 * itself or through `related()`, since an anonymous caller works in no organization.
 */
export const checkRoleLimits = (registry: Registry, limits: readonly RoleLimit[]) => {
  for (const { role, capability, fields, filter } of limits) {
    const name = capability.slice(0, capability.indexOf('.'))
    const entry = registry.find(name)
    if (!entry) throw new Error(`Role "${role}" limits "${capability}" but "${name}" is not a resource`)
    const { model } = entry
    const unknown = fields?.find((field) => !Object.hasOwn(model.fields, field))
    if (unknown) throw new Error(`Role "${role}" lists the field "${unknown}" for "${capability}" but ${name} has no such field`)
    if (role === anonymousRole && model.tenant) throw new Error(`The anonymous role grants "${capability}" on ${name}, which is tenant-scoped, but an anonymous caller works in no organization`)
    if (!filter) continue
    const problem = filterProblem(registry, entry, filter)
    if (problem) throw new Error(`Role "${role}" limits "${capability}" to a filter that does not fit ${name}: ${problem}`)
    const tenantTerm = role === anonymousRole && relatedTerms(filter).find(({ resource }) => registry.find(resource)?.model.tenant)
    if (tenantTerm) throw new Error(`The anonymous role limits "${capability}" with related() on ${tenantTerm.resource}, which is tenant-scoped, but an anonymous caller works in no organization`)
  }
}
