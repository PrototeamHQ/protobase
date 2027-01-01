import { lookupRead, withLookupRead, type LookupRead, type Scope } from '@protobase/query'
import type { FieldModel, ResolvedAccess, ResourceModel } from '@protobase/schema'
import { lookupLink, picksOne } from '@protobase/schema/internal'
import { pickRead } from './lookup-pick'
import type { Entry } from './registry'
import { outsideTenant } from './tenant'
import type { ReadSession } from './types'

/** The caller's access on a linked resource: what they may do, its full model, the fields they see and their scope. */
type LinkedAccess = { resolved: ResolvedAccess; full: ResourceModel; model: ResourceModel; scope: Scope }
/**
 * What a lookup field reads of a linked resource: `operation` and `reads` name what the caller must be allowed of it and the
 * fields they must read, and `lookups` reads its lookup fields of the one record there is too, as a picking lookup's
 * filters may.
 */
export type LinkedOptions = { lookups?: boolean; operation?: 'read' | 'list'; reads: readonly string[] }
type AccessOf = (entry: Entry, options: LinkedOptions) => Promise<LinkedAccess>

/** Which lookup fields a read resolves: all, none, or those reading the one record there is (`plain`), as a picking lookup's filters read them. */
export type LookupsToRead = boolean | 'plain'

// A picking lookup's filters read the linked resource's own lookup fields the caller reads, and the resources its
// `related()` terms list as the caller lists them, in their tenant
const pickOf = async (entry: Entry, field: FieldModel, session: ReadSession, readable: ResourceModel, linked: Entry, accessOf: AccessOf, find: (name: string) => Entry | undefined) => {
  const access = await accessOf(linked, { lookups: true, reads: [] })
  const lookupsRead = Object.fromEntries(Object.entries(access.model.fields).filter(([, read]) => read.lookup))
  const model = { ...access.full, fields: { ...access.full.fields, ...lookupsRead } }
  const termAccess = async (resource: string, key: string) => {
    const target = find(resource)
    if (!target || outsideTenant(target, session)) return
    return accessOf(target, { operation: 'list', reads: [key] })
  }
  return pickRead(entry.model, readable, field, model, (name) => find(name)?.model, termAccess)
}

const readOf = async (entry: Entry, field: FieldModel, session: ReadSession, readable: ResourceModel, accessOf: AccessOf, find: (name: string) => Entry | undefined): Promise<LookupRead | undefined> => {
  // Startup has checked every resource and field a lookup names (`checkLookups`), so a missing one is a bug
  const link = lookupLink(entry.model, field, (name) => find(name)?.model)
  if (!link) throw new Error(`Lookup field "${field.name}" of "${entry.name}" names a resource or field the app does not have`)
  const { via, from } = field.lookup!
  if (from === undefined && !Object.hasOwn(readable.fields, via)) return
  if (!Object.hasOwn(readable.fields, link.link.name)) return
  const linked = find(link.linked.name)!
  if (outsideTenant(linked, session)) return
  const access = await accessOf(linked, { reads: [link.value.name, ...(from === undefined ? [] : [via])] })
  if (!access.resolved.operations.read || access.resolved.recordChecks.includes('read')) return
  if (!access.model.fields[link.value.name] || (from !== undefined && !access.model.fields[via])) return
  const pick = picksOne(field.lookup!) ? await pickOf(entry, field, session, readable, linked, accessOf, find) : undefined
  if (picksOne(field.lookup!) && !pick) return
  return lookupRead({ model: access.full, scope: access.scope, value: link.value, match: link.match, link: link.link, ...(pick && { pick }) })
}

/**
 * The lookup fields of `readable` the caller sees, each as `/meta` shows it (`shown`) and as a query reads it (`read`):
 * those whose linked field the caller reads, on a linked resource they read without a record-level rule, in their
 * tenant. The linked records keep to the caller's scope on them: soft delete, tenant, row filter and the parents they
 * read; in a list across organizations, to their scope in any of those. Through this resource's own relation the caller reads that relation too; through another resource's, its
 * relation to this one.
 */
export const lookupFields = async (entry: Entry, session: ReadSession, readable: ResourceModel, accessOf: AccessOf, find: (name: string) => Entry | undefined, which: LookupsToRead = true) => {
  const fields = Object.values(readable.lookups ?? {}).filter((field) => which === true || (which === 'plain' && !picksOne(field.lookup!)))
  const found = await Promise.all(fields.map(async (field) => ({ field, read: await readOf(entry, field, session, readable, accessOf, find) })))
  const seen = found.filter((lookup): lookup is { field: FieldModel; read: LookupRead } => lookup.read !== undefined)
  return {
    shown: Object.fromEntries(seen.map(({ field }) => [field.name, field])),
    read: Object.fromEntries(seen.map(({ field, read }) => [field.name, withLookupRead(field, read)])),
  }
}
