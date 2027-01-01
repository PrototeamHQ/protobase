import type { ParentRead, Scope } from '@protobase/query'
import type { ResolvedAccess, ResourceModel } from '@protobase/schema'
import type { Entry } from './registry'
import { keyItemType } from './related-term-page'
import { outsideTenant } from './tenant'
import type { ReadSession } from './types'

/** The caller's access on a parent resource and their scope there, its own parents followed unless `chain` holds it. */
type AccessOf = (entry: Entry, chain: readonly string[]) => Promise<{ resolved: ResolvedAccess; full: ResourceModel; scope: Scope }>

/**
 * The parents the caller must read for a record of `entry` to be seen (`.parent(fk, 'read')`), each with the caller's
 * scope on the parent's resource: tenant, read row filter, soft delete and its own parents. A caller who cannot read the
 * parent resource, or whose read rule there needs the record, which no query can express, reads no parent. `chain` holds
 * the resources whose parents led here: one already on it is not followed further, so a resource that is its own parent,
 * such as a tree, is checked one level up. Reached as its own parent, the last on `chain`, it still follows its other
 * parents, so a reply read through its thread keeps to the thread's channel too. A parent its fields name
 * (`.parentNamedBy()`) is read in each resource it may be of, its own one level up too.
 */
export const parentReads = async (entry: Entry, session: ReadSession, chain: readonly string[], accessOf: AccessOf, find: (name: string) => Entry | undefined): Promise<ParentRead[]> => {
  const ownParent = chain.at(-1) === entry.name
  if (!ownParent && chain.includes(entry.name)) return []
  const isSelf = (field: string) => entry.model.fields[field]!.relation!.resource === entry.name
  const reads = (entry.model.parents ?? []).filter((parent) => parent.access === 'read' && !(ownParent && isSelf(parent.field)))
  const readIn = async (parentEntry: Entry) => {
    if (outsideTenant(parentEntry, session)) return
    const access = await accessOf(parentEntry, [...chain, entry.name])
    if (!access.resolved.operations.read || access.resolved.recordChecks.includes('read')) return
    return { model: access.full, key: access.full.fields[access.full.primaryKey[0]!]!, scope: access.scope }
  }
  const named = entry.model.parentNamedBy
  const among = named && (await Promise.all(Object.keys(named.among).filter((resource) => !(ownParent && resource === entry.name)).map(async (resource) => {
    const parentEntry = find(resource)
    const type = keyItemType(parentEntry)
    const parent = parentEntry && type && (await readIn(parentEntry))
    return parent ? [{ resource, type, parent }] : []
  })))
  const related = await Promise.all(reads.map(async ({ field }): Promise<ParentRead> => {
    const relation = entry.model.fields[field]!
    const parentEntry = find(relation.relation!.resource)
    if (!parentEntry) throw new Error(`Parent "${field}" of "${entry.name}" points at "${relation.relation!.resource}", which the app does not have`)
    const parent = await readIn(parentEntry)
    return { field: relation, ...(parent && { parent }) }
  }))
  return named ? [...related, { field: entry.model.fields[named.key]!, among: { of: entry.model.fields[named.resource]!, reads: among!.flat() } }] : related
}
