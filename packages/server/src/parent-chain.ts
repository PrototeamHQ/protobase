import type { ParentAccess } from '@protobase/schema'
import type { Entry } from './registry'
import { requestAccess, type RequestAccess } from './request-access'
import type { WriteRequest } from './write-shared'

/**
 * A parent rule (`.parent()`) as a write that reads, then writes in a batch checks it (`parent-checks.ts`): the
 * relation, the access it needs, the caller's access to the parent's resource, whether that access allows the need at
 * all, whether a record-level rule decides on the parent in code, and, for `update`, the parent's own parents.
 */
export type ParentNode = { field: string; need: ParentAccess; entry: Entry; access: RequestAccess; allowed: boolean; inCode: boolean; parents: ParentNode[] }

const hasValue = (body: unknown, field: string) =>
  typeof body === 'object' && body !== null && (body as Record<string, unknown>)[field] !== undefined && (body as Record<string, unknown>)[field] !== null

/**
 * The parent rules a write of `access`'s resource checks, resolved for its caller, or `undefined` when they keep the
 * write in its transaction (`parentGuard`): a resource met twice on the way up, whose records can form a cycle the
 * batch cannot tell; a record-level rule on a parent's parent, which the read would only find in a second round trip;
 * one on a resource without an ETag column, whose row the write cannot guard as read; a create whose body leaves such a
 * parent to a default or trigger, which only the row as written names; and an update that moves the record to another
 * such parent, which the read, made before the input is checked, does not know.
 */
export const parentChain = async (access: RequestAccess, request: WriteRequest): Promise<ParentNode[] | undefined> => {
  const resolved = new Map<string, Promise<RequestAccess>>()
  const accessOf = (entry: Entry) => {
    if (!resolved.has(entry.name)) resolved.set(entry.name, requestAccess(access.deps, entry, access.session))
    return resolved.get(entry.name)!
  }
  const nodes = async (of: RequestAccess, seen: string[]): Promise<ParentNode[] | undefined> => {
    const found: ParentNode[] = []
    for (const { field, access: need } of of.full.parents ?? []) {
      const resource = of.full.fields[field]!.relation!.resource
      if (seen.includes(resource)) return
      const entry = access.deps.registry.find(resource)
      if (!entry) throw new Error(`Parent "${field}" of "${of.entry.name}" points at "${resource}", which the app does not have`)
      const parent = await accessOf(entry)
      const { operations, recordChecks } = parent.resolved
      const allowed = Boolean(operations.read) && (need === 'read' || Boolean(operations.update))
      const inCode = allowed && (recordChecks.includes('read') || (need === 'update' && recordChecks.includes('update')))
      if (inCode && (of !== access || !entry.etag)) return
      if (inCode && request.operation === 'create' && !hasValue(request.body, field)) return
      if (inCode && request.operation === 'update' && hasValue(request.body, field)) return
      const parents = need === 'update' && allowed ? await nodes(parent, [...seen, resource]) : []
      if (!parents) return
      found.push({ field, need, entry, access: parent, allowed, inCode, parents })
    }
    return found
  }
  return nodes(access, [access.entry.name])
}
