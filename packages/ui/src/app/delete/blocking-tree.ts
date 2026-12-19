import { createWhere, printFilter, type ResourceModel } from '@protobase/schema'
import { encodeKey } from '@protobase/schema/internal'
import type { DeleteBlockers } from '@protobase/client'
import { recordKey } from '../../live/model-helpers'

const where = createWhere()

/**
 * A record of the tree: its resource, URL key and the `parts` of that key the API deletes it by, `parent`, the id of
 * the first record found that it points at, and `etag`, the version it was found in, which its delete requires.
 */
export type TreeRecord = { id: string; resource: string; key: string; parts: Array<string | number>; parent: string; etag?: string }

/**
 * The records that point at a record, and those that point at them, all the way down, as far as the user sees them:
 * `records` in the order they were found, `order`, the rounds their ids are deleted in, so no record is deleted while
 * another still points at it, and `circular`, the ids of records that point at each other in a circle, which no order
 * deletes one after another.
 */
export type BlockingTree = { records: TreeRecord[]; order: string[][]; circular: string[] }

/** Every row of `resource` matching `filter` with these `fields`, read page by page. */
export type ListAll = (resource: string, filter: string, fields: string[]) => Promise<Array<Record<string, unknown>>>

export type WalkInput = {
  root: { resource: string; key: string }
  blockers: Record<string, DeleteBlockers>
  resources: Record<string, ResourceModel>
  list: ListAll
}

export const recordId = (resource: string, key: string) => `${resource}/${key}`

// The records of one resource the next level reads, by each field pointing at the level, with the resource it points
// at and the keys of the level's records of it
type Request = Map<string, { target: string; keys: Set<string> }>

const requestsOf = (level: TreeRecord[], blockers: WalkInput['blockers'], resources: WalkInput['resources']) => {
  const requests = new Map<string, Request>()
  for (const record of level) {
    for (const { resource, field } of blockers[record.resource]?.pointing ?? []) {
      // A resource the app does not show the user holds records they cannot see
      if (!resources[resource]) continue
      const fields = requests.get(resource) ?? new Map()
      const pointing = fields.get(field) ?? { target: record.resource, keys: new Set<string>() }
      pointing.keys.add(record.key)
      fields.set(field, pointing)
      requests.set(resource, fields)
    }
  }
  return requests
}

// The ids in the rounds they are deleted in: first those nothing left points at. The ids left over point at each other
// in a circle, or are pointed at from one: each delete would find another still pointing at it, so they are `circular`.
// `pointing` holds each record's id with the ids of the records it points at.
const deleteRounds = (ids: string[], pointing: Map<string, Set<string>>) => {
  const pointedAtBy = new Map(ids.map((id) => [id, 0]))
  for (const targets of pointing.values()) for (const target of targets) pointedAtBy.set(target, (pointedAtBy.get(target) ?? 0) + 1)
  const rounds: string[][] = []
  let left = ids
  for (let round = left.filter((id) => pointedAtBy.get(id) === 0); round.length > 0; round = left.filter((id) => pointedAtBy.get(id) === 0)) {
    for (const id of round) for (const target of pointing.get(id) ?? []) pointedAtBy.set(target, pointedAtBy.get(target)! - 1)
    rounds.push(round)
    left = left.filter((id) => !round.includes(id))
  }
  return { rounds, circular: left }
}

/**
 * Walks the records pointing at `root`, level by level, with one list call per resource and level through the user's
 * own access, so it finds only those they may see; the delete tells about the rest.
 */
export const walkBlockingTree = async ({ root, blockers, resources, list }: WalkInput): Promise<BlockingTree> => {
  const rootId = recordId(root.resource, root.key)
  const found = new Map<string, TreeRecord>()
  const pointing = new Map<string, Set<string>>()
  let level: TreeRecord[] = [{ id: rootId, ...root, parts: [root.key], parent: '' }]
  while (level.length > 0) {
    const next: TreeRecord[] = []
    for (const [resource, fields] of requestsOf(level, blockers, resources)) {
      const model = resources[resource]!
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
        const record = { id, resource, key, parts, parent: others[0] ?? targets[0]!, ...(typeof row.etag === 'string' && { etag: row.etag }) }
        found.set(id, record)
        next.push(record)
      }
    }
    level = next
  }
  // The rounds take the root with its own pointing, as a record of the tree it points at points back at it in a circle;
  // it then goes last, on its own, and the rounds hold what is deleted before it
  const { rounds, circular } = deleteRounds([...found.keys(), rootId], pointing)
  const order = rounds.map((round) => round.filter((id) => id !== rootId)).filter((round) => round.length > 0)
  return { records: [...found.values()], order, circular: circular.filter((id) => id !== rootId) }
}
