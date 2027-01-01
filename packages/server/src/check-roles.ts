import { anonymousRole, checkFilter, type FilterExpr, type RoleEntry, type RoleLimit } from '@protobase/schema'
import { allOrganizations, heldCapabilities, mapRelated, parseCapability, relatedTerms } from '@protobase/schema/internal'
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

/** Stops startup on a `readWithoutOrganization` rule of a resource whose records belong to no organization at all. */
export const checkWithoutOrganization = (registry: Registry) => {
  const odd = registry.entries.find(({ model, source }) => source.accessRules.readWithoutOrganization && !model.tenant)
  if (odd) throw new Error(`"${odd.name}" has a readWithoutOrganization access rule but no .tenant(): declare the field that holds a record's organization, or let its read rule decide`)
}

/**
 * Stops startup on a role granted reading every organization of what belongs to none: a name that is no resource with a
 * tenant, or a field list without the tenant field, which tells which organization a record is in. Nor may its filter
 * follow `related()` to a resource with a tenant, which is read in the one organization a request works in.
 */
export const checkAllOrganizations = (registry: Registry, definitions: Record<string, unknown>) => {
  for (const [role, entries] of Object.entries(definitions)) {
    if (!Array.isArray(entries)) continue
    for (const { capability, fields, filter } of heldCapabilities(role, entries as readonly RoleEntry[])) {
      const { name, scope } = parseCapability(capability)
      if (scope !== allOrganizations) continue
      const tenant = registry.find(name)?.model.tenant
      if (!tenant) throw new Error(`Role "${role}" grants "${capability}" but "${name}" is not a resource whose records belong to organizations: declare its \`.tenant()\`, or grant "${name}.read"`)
      if (fields && !fields.includes(tenant)) throw new Error(`Role "${role}" lists fields for "${capability}" without "${tenant}", which tells which organization a record is in: add it`)
      const tenantTerm = filter && relatedTerms(filter).find(({ resource }) => registry.find(resource)?.model.tenant)
      if (tenantTerm) throw new Error(`Role "${role}" limits "${capability}" with related() on ${tenantTerm.resource}, which is tenant-scoped, but a read of every organization works in none`)
    }
  }
}
