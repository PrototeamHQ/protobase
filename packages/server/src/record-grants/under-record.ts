import { sql } from 'kysely'
import type { KeyValue } from '@protobase/schema'
import { badRequest } from '../problem'
import type { Registry } from '../registry'
import { grantPath, namedKey, type Path, type Right } from './path'
import { atNamedKey, branch, keyAt, keyJson, namedConditions, star } from './predicate'

// A wildcard above a named descendant must not show it under every parent. Follow the actual links
// down to the last named key. A suffix of wildcards also applies when that branch has no records yet.
const below = (path: Path, keys: KeyValue[][], organization: KeyValue) => {
  const rest = path.slice(keys.length)
  const choices = Array.from({ length: rest.length + 1 }, (_, count) => {
    const suffix = rest.slice(count).map((_, i) => sql`${keyAt(keys.length + count + i)} = ${star}`)
    if (count) {
      const prefix = path.slice(0, keys.length + count)
      const { tables, conditions } = branch(prefix, organization)
      conditions.push(...namedConditions(prefix, keys))
      for (let i = keys.length; i < prefix.length - 1; i++) {
        conditions.push(sql`(${keyAt(i)} = ${star} or ${keyAt(i)} = ${keyJson(path[i]!, 'r' + i)})`)
      }
      conditions.push(...atNamedKey(prefix.at(-1)!, prefix.length - 1))
      suffix.push(sql`exists (select from ${sql.join(tables)} where ${sql.join(conditions, sql` and `)})`)
    }
    return sql`(${sql.join(suffix, sql` and `)})`
  })
  return sql`(${sql.join(choices, sql` or `)})`
}

export const underRecord = (registry: Registry, organization: KeyValue, prefix: Right) => {
  const paths = registry.entries.filter((entry) => entry.model.recordGrants?.actions.length)
    .map((entry) => grantPath(entry, registry.find))
    .filter((path) => path.length * 2 >= prefix.length && prefix.every((part, i) => i % 2 || part === path[i / 2]!.name))
  if (!prefix.length || prefix.length % 2 || !paths.length) throw badRequest('invalid-path', 'Name a record and its parents in order')
  const path = paths[0]!.slice(0, prefix.length / 2)
  const keys = path.map((node, i) => namedKey(node, prefix[2 * i + 1]))
  const descendants = paths.map((candidate) => {
    const conditions = [
      sql`jsonb_array_length(g."right") = ${candidate.length * 2 + 1}`,
      ...candidate.map((node, i) => sql`g."right" ->> ${sql.lit(2 * i)} = ${node.name}`),
    ]
    if (candidate.length > path.length) conditions.push(below(candidate, keys, organization))
    return sql`(${sql.join(conditions, sql` and `)})`
  })
  return { path, keys, where: (locked: Right) => sql`${positions(path, locked)} and (${sql.join(descendants, sql` or `)})` }
}

const positions = (path: Path, locked: Right) => {
  const matches = locked.map((key, i) => sql`${keyAt(i)} in (${star}, ${JSON.stringify(key)}::jsonb)`)
  // Containment alone ignores order and can even find a scalar inside a composite key.
  // Use the nearest named key for each wildcard suffix. A wildcard at the root has its own partial
  // index, so it never probes the common "*" element of every other branch.
  const candidates = path.map((_, i) => {
    const suffix = path.slice(i + 1).map((_, j) => sql`${keyAt(i + j + 1)} = ${star}`)
    return sql`(${sql.join([sql`g."right" @> ${JSON.stringify([locked[i]])}::jsonb`, ...suffix], sql` and `)})`
  })
  return sql`(${sql.join(candidates, sql` or `)} or ${keyAt(0)} = ${star}) and ${sql.join(matches, sql` and `)}`
}
