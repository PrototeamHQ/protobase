import { sql, type RawBuilder, type SqlBool } from 'kysely'
import { inKeyQuery, scoped } from '@protobase/query'
import type { KeyValue } from '@protobase/schema'
import type { ResolvedNames } from '../better-auth/names/resolve-names'
import type { Entry, Registry } from '../registry'
import { tableId } from '../sql-parts'
import type { Session } from '../types'
import { grantPath, type Path } from './path'

type Part = RawBuilder<unknown>
const and = (parts: Part[]) => sql.join(parts, sql` and `)
export const alias = (i: number) => `r${i}`
const column = (entry: Entry, field: string, name: string) => sql.id(name, entry.model.fields[field]!.column)
export const primary = (entry: Entry, name: string) => entry.model.primaryKey.map((field) => column(entry, field, name))
const tuple = (parts: Part[]) => sql`(${sql.join(parts)})`

// JSON numbers for integers, strings for bigint, text and uuid. One composite key occupies one slot.
export const keyJson = (entry: Entry, name: string) => {
  const parts = primary(entry, name).map((part, j) => entry.keyTypes[j] === 'bigint' ? sql`${part}::text` : part)
  return parts.length === 1 ? sql`to_jsonb(${parts[0]})` : sql`jsonb_build_array(${sql.join(parts)})`
}

export const memberOf = (names: ResolvedNames, session: Session, inFunction = false) => {
  const member = names.table('member')
  const m = member.columns
  const source = inFunction ? scoped(member.schema ? `${member.schema}.${member.name}` : member.name) : member
  return sql`select id from ${source} as m where ${m.user_id} = ${session.user.id} and ${m.organization_id} = ${session.organization!.id}`
}

/** One join per declared relation, always in the active organization and through live rows only. */
export const branch = (path: Path, organization: KeyValue, outerLeaf = false) => {
  const tables = path.map(({ model }, i) => sql`${tableId(model)} as ${sql.id(alias(i))}`)
  const conditions = path.flatMap((entry, i) => {
    const { model } = entry
    const name = outerLeaf && i === path.length - 1 ? 't' : alias(i)
    const relation = model.recordGrants?.parent && model.fields[model.recordGrants.parent]!.relation
    return [
      ...(model.tenant ? [sql`${column(entry, model.tenant, name)} = ${organization}`] : []),
      ...(model.softDelete ? [sql`${column(entry, model.softDelete, name)} is null`] : []),
      ...(relation ? [sql`${tuple(relation.columns.map((c) => sql.id(name, c)))} = ${tuple(primary(path[i - 1]!, alias(i - 1)))}`] : []),
    ]
  })
  return { tables, conditions }
}

export const namedConditions = (path: Path, keys: (KeyValue[] | undefined)[]) =>
  path.flatMap((entry, i) => keys[i] ? primary(entry, alias(i)).map((col, j) => sql`${col} = ${keys[i]![j]}`) : [])

export const keyAt = (i: number) => sql`(g."right" -> ${sql.lit(2 * i + 1)})`
export const star = sql`'"*"'::jsonb`

/** Containment in the giving direction. Asking for a wildcard leaves only a wildcard in that position. */
export const variants = (path: Path, keys: Part[], action: string) => {
  const choices = [...keys, sql`to_jsonb(${'action:' + action}::text)`]
  const sources = choices.map((value, i) => {
    const wildcard = i === keys.length ? sql`'"action:*"'::jsonb` : star
    return sql`(values (${value}), (${wildcard})) as ${sql.id('v' + i)}(k)`
  })
  const parts = path.flatMap(({ name }, i) => [sql`${name}::text`, sql.id('v' + i, 'k')])
  return sql`select jsonb_build_array(${sql.join([...parts, sql.id('v' + path.length, 'k')])}) from ${sql.join(sources, sql` cross join `)}`
}

// A point check probes the unique index for the exact and wildcard variants together.
export const grantMatch = (path: Path, names: ResolvedNames, session: Session, action: string, inFunction = false) => {
  const rights = variants(path, path.map((entry, i) => keyJson(entry, alias(i))), action)
  return sql<SqlBool>`exists (select from (${memberOf(names, session, inFunction)}) m cross join (${rights}) as wanted(value)
    cross join lateral (select from record_access.grants g
      where g.membership_id = m.id and g."right" = wanted.value limit 1 ${inFunction ? sql`for share` : sql``}) matched)`
}

const point = (path: Path, names: ResolvedNames, session: Session, action: string) => {
  const organization = session.organization!.id
  const { tables, conditions } = branch(path, organization)
  const leaf = path.at(-1)!
  const target = sql`${tuple(primary(leaf, alias(path.length - 1)))} = ${tuple(primary(leaf, 't'))}`
  return sql<SqlBool>`exists (select from ${sql.join(tables)} where ${and([...conditions, target, grantMatch(path, names, session, action)])})`
}

// Cast a named position to the types of its indexed key. A wildcard, or a key in the same position of
// an unrelated right in the inverse lookup, must never reach those casts.
export const atNamedKey = (entry: Entry, i: number) => {
  const key = sql`case when g."right" ->> ${sql.lit(2 * i)} = ${entry.name} then nullif(${keyAt(i)}, ${star}) end`
  const fields = primary(entry, alias(i))
  return fields.map((field, j) => {
    const part = fields.length === 1 ? sql`(${key}) #>> '{}'` : sql`(${key}) ->> ${sql.lit(j)}`
    // Text fields can be char(n). Cast to the column's own type so the index and padding both match.
    if (entry.keyTypes[j] === 'text') {
      const name = entry.model.fields[entry.model.primaryKey[j]!]!.column
      return sql`${field} = (jsonb_populate_record(null::${tableId(entry.model)}, jsonb_build_object(${name}::text, ${part}))).${sql.id(name)}`
    }
    return sql`${field} = (${part})::${sql.raw(entry.keyTypes[j]!)}`
  })
}

// Drive each branch from the deepest named key, with only indexed child links below it. Cast the selector,
// never the indexed column. MATERIALIZED keeps unrelated resources and wildcards out of the casts.
const list = (path: Path, organization: KeyValue, member: Part, action: string, namedOnly = false) => {
  const leaf = path.at(-1)!
  const { tables, conditions } = branch(path, organization)
  const names = path.map(({ name }, i) => sql`g."right" ->> ${sql.lit(2 * i)} = ${name}`)
  const branches = (namedOnly ? path : [...path, undefined]).map((node, index) => {
    const at = node ? index : -1
    const matches = path.flatMap((entry, i) => {
      const key = keyAt(i)
      if (i > at) return [sql`${key} = ${star}`]
      if (i < at) return [sql`(${key} = ${star} or ${key} = ${keyJson(entry, alias(i))})`]
      return atNamedKey(entry, i)
    })
    return sql`select ${sql.join(primary(leaf, alias(path.length - 1)))} from held g, ${sql.join(tables)} where ${and([...conditions, ...matches])}`
  })
  const keys = sql`with held as materialized (
    select g."right" from record_access.grants g where g.membership_id in (${member}) and ${and(names)}
      and jsonb_array_length(g."right") = ${path.length * 2 + 1} and g."right" ->> -1 in (${'action:' + action}, 'action:*')
    ) ${sql.join(branches, sql` union all `)}`
  // An ordered semijoin can walk the entire outer index to reach a few high keys. With a scalar
  // array Postgres probes the primary key directly, even on a page sorted by that same key.
  const columns = primary(leaf, 't')
  return columns.length === 1 ? sql<SqlBool>`${columns[0]} = any(array(${keys}))` : sql<SqlBool>`${tuple(columns)} in (${keys})`
}

// An unrestricted wildcard should page the live branch itself, without first collecting all its keys.
// Postgres tests the two mutually exclusive alternatives once and can push the cursor and sort into each.
const pages = (path: Path, organization: KeyValue, member: Part, action: string) => {
  const { tables, conditions } = branch(path, organization, true)
  const selectors = path.flatMap((entry) => [entry.name, '*'])
  const rights = [action, '*'].map((name) => sql`${JSON.stringify([...selectors, 'action:' + name])}::jsonb`)
  const all = sql`exists (select from record_access.grants where membership_id in (${member}) and "right" in (${sql.join(rights)}))`
  const parents = tables.slice(0, -1)
  const alive = parents.length ? [sql`exists (select from ${sql.join(parents)} where ${and(conditions)})`] : conditions
  return [sql<SqlBool>`(${and([all, ...alive])})`, sql<SqlBool>`(not ${all} and ${list(path, organization, member, action, true)})`] as const
}

export const recordFilter = (entry: Entry, find: Registry['find'], names: ResolvedNames, session: Session) => (action: string) => {
  const path = grantPath(entry, find)
  const member = memberOf(names, session)
  return inKeyQuery(entry.model.primaryKey[0]!,
    (byKey) => byKey ? point(path, names, session, action) : list(path, session.organization!.id, member, action),
    () => pages(path, session.organization!.id, member, action))
}
