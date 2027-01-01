import type { Registry } from './registry'

/**
 * Stops startup on a `.parent()` whose relation cannot find the parent record: a resource the app does not have, or one
 * whose key is not exactly one field, the relation's one column; and on a `.parentNamedBy()` that gives another field
 * than that one as the key of a resource, or the resource itself.
 */
export const checkParents = (registry: Registry) => {
  const problems = registry.entries.flatMap(({ name, model }) => (model.parents ?? []).flatMap(({ field }) => {
    const resource = model.fields[field]!.relation!.resource
    const parent = registry.find(resource)?.model
    if (!parent) return [`${name} parent "${field}": unknown resource "${resource}"`]
    return parent.primaryKey.length === 1 ? [] : [`${name} parent "${field}": "${resource}" has a key of ${parent.primaryKey.length} fields, not one`]
  }))
  const named = registry.entries.flatMap(({ name, model }) => Object.entries(model.parentNamedBy?.among ?? {}).flatMap(([resource, key]) => {
    const parent = registry.find(resource)?.model
    if (!parent) return [`${name} parentNamedBy: unknown resource "${resource}"`]
    // Each would be read by who reads the one it names, and that one in turn, without end
    if (resource === name) return [`${name} parentNamedBy: a record cannot name one of "${name}" itself`]
    return parent.primaryKey.length === 1 && parent.primaryKey[0] === key ? [] : [`${name} parentNamedBy: the key of "${resource}" is ${parent.primaryKey.map((part) => `"${part}"`).join(' and ')}, not "${key}"`]
  }))
  problems.push(...named)
  if (problems.length > 0) throw new Error(`The parents cannot find the records they point at:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
}

/**
 * The resources whose lists would read across tenants (`tenantAcross`) but keep to the parents the caller reads, which
 * are resolved in the caller's own tenant only: they list that tenant alone.
 */
export const parentWarnings = (registry: Registry) =>
  registry.entries
    .filter(({ model }) => model.tenantAcross && (model.parentNamedBy || model.parents?.some((parent) => parent.access === 'read')))
    .map(({ name }) => `"${name}" keeps to the parents its readers read (.parent(..., 'read')), so its lists read the caller's own tenant only: tenantAcross is ignored`)
