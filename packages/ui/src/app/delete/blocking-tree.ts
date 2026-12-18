import { createWhere, printFilter, type ResourceModel } from '@protobase/schema'
import { encodeKey } from '@protobase/schema/internal'
import type { DeleteBlockers, ResourcePermissions } from '@protobase/client'
import { recordKey } from '../../live/model-helpers'

const where = createWhere()

/**
 * A record of the tree: its resource, URL key and the `parts` of that key the API deletes it by, and `parent`, the id of
 * the first record found that it points at.
 */
export type TreeRecord = { id: string; resource: string; key: string; parts: Array<string | number>; parent: string }

/**
 * The records that point at a record, and those that point at them, all the way down: `records` in the order they were
 * found, and `order`, the rounds their ids are deleted in, so no record is deleted while another still points at it.
 * `denied` when the user may not delete some of them (`permission`), or they cannot be deleted from here: they only go to
 * the trash, which keeps them pointing, or they point at each other in a circle (`unsupported`).
 */
export type BlockingTree = { kind: 'tree'; records: TreeRecord[]; order: string[][] } | { kind: 'denied'; reason: 'permission' | 'unsupported' }

/** Every row of `resource` matching `filter` with these `fields`, read page by page. */
export type ListAll = (resource: string, filter: string, fields: string[]) => Promise<Array<Record<string, unknown>>>

export type WalkInput = {
  root: { resource: string; key: string }
  blockers: Record<string, DeleteBlockers>
  resources: Record<string, ResourceModel>
  permissions: Record<string, ResourcePermissions>
  list: ListAll
}

export const recordId = (resource: string, key: string) => `${resource}/${key}`

// The records of one resource the next level reads, by each field pointing at the level, with the resource it points
// at and the keys of the level's records of it
type Request = Map<string, { target: string; keys: Set<string> }>

const requestsOf = (level: TreeRecord[], blockers: WalkInput['blockers']) => {
  const requests = new Map<string, Request>()
  for (const record of level) {
    const found = blockers[record.resource]
    if (!found) continue
    if (found.unseen) return
    for (const { resource, field } of found.pointing) {
      const fields = requests.get(resource) ?? new Map()
      const pointing = fields.get(field) ?? { target: record.resource, keys: new Set<string>() }
      pointing.keys.add(record.key)
      fields.set(field, pointing)
      requests.set(resource, fields)
    }
  }
  return requests
}

// The ids in the rounds they are deleted in: first those nothing left points at; `undefined` for records that point at
// each other in a circle. `pointing` holds each record's id with the ids of the records it points at.
const deleteRounds = (ids: string[], pointing: Map<string, Set<string>>) => {
  const pointedAtBy = new Map(ids.map((id) => [id, 0]))
  for (const targets of pointing.values()) for (const target of targets) pointedAtBy.set(target, (pointedAtBy.get(target) ?? 0) + 1)
  const rounds: string[][] = []
  let left = ids
  while (left.length > 0) {
    const round = left.filter((id) => pointedAtBy.get(id) === 0)
    if (round.length === 0) return
    for (const id of round) for (const target of pointing.get(id) ?? []) pointedAtBy.set(target, pointedAtBy.get(target)! - 1)
    rounds.push(round)
    left = left.filter((id) => !round.includes(id))
  }
  return rounds
}

/**
 * Walks the records pointing at `root`, level by level, with one list call per resource and level through the user's
 * own access, which sees only what they may see. A resource whose blockers are `unseen`, or that the user may not
 * delete, denies the delete; so does one that soft deletes, as its records stay in the trash, still pointing.
 */
export const walkBlockingTree = async ({ root, blockers, resources, permissions, list }: WalkInput): Promise<BlockingTree> => {
  const rootId = recordId(root.resource, root.key)
  const found = new Map<string, TreeRecord>()
  const pointing = new Map<string, Set<string>>()
  let level: TreeRecord[] = [{ id: rootId, ...root, parts: [root.key], parent: '' }]
  while (level.length > 0) {
    const requests = requestsOf(level, blockers)
    if (!requests) return { kind: 'denied', reason: 'permission' }
    const next: TreeRecord[] = []
    for (const [resource, fields] of requests) {
      const model = resources[resource]
      if (!model || !permissions[resource]?.delete) return { kind: 'denied', reason: 'permission' }
      if (model.softDelete) return { kind: 'denied', reason: 'unsupported' }
      const filter = printFilter(where.or(...[...fields].map(([field, { keys }]) => where.in(field, [...keys]))))
      const rows = await list(resource, filter, [...new Set([...model.primaryKey, ...fields.keys()])])
      for (const row of rows) {
        const parts = [recordKey(model, row)].flat()
        const key = encodeKey(parts)
        const id = recordId(resource, key)
        const targets = [...fields].flatMap(([field, { target, keys }]) => (keys.has(String(row[field])) ? [recordId(target, String(row[field]))] : []))
        // A record pointing at itself is deleted with itself
        const others = targets.filter((target) => target !== id)
        pointing.set(id, new Set([...(pointing.get(id) ?? []), ...others]))
        if (found.has(id) || id === rootId) continue
        const record = { id, resource, key, parts, parent: others[0] ?? targets[0]! }
        found.set(id, record)
        next.push(record)
      }
    }
    level = next
  }
  // The root goes last, by the regular delete; the rounds hold what is deleted before it
  pointing.delete(rootId)
  const order = deleteRounds([...found.keys()], new Map([...pointing].map(([id, targets]) => [id, new Set([...targets].filter((target) => target !== rootId))])))
  if (!order) return { kind: 'denied', reason: 'unsupported' }
  return { kind: 'tree', records: [...found.values()], order }
}
