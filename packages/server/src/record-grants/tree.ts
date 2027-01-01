import { sql, type SqlBool } from 'kysely'
import { inKeyQuery, type Db } from '@protobase/query'
import { effectiveRoles, globalRoles, parseAppRoles } from '../better-auth/organizations/app-roles'
import type { Deps } from '../deps'
import { listRecords } from '../list-service'
import { badRequest } from '../problem'
import { inOneOrganization } from '../every-organization'
import { requestAccess } from '../request-access'
import type { Session } from '../types'
import { grantPath, namedKey, type Key, type Path, type Right } from './path'
import { branch, namedConditions, primary, star, variants } from './predicate'
import type { Manager } from './manager'

export const grantSummary = async (trx: Db, deps: Deps, { member, organization }: Manager) => {
  const user = deps.grantNames!.table('user')
  const m = member.columns
  const { rows } = await sql<{ memberId: string; app: unknown; global: string; records: number; wildcards: number }>`
    select m.id as "memberId", m.${m.app_roles} as app, u.${user.columns.role} as global, counts.*
    from ${member} m join ${user} u on u.id = m.${m.user_id}
    cross join lateral (
      select count(distinct ("right" - -1)) filter (where "right" -> -2 <> ${star})::int as records,
             count(distinct ("right" - -1)) filter (where "right" -> -2 = ${star})::int as wildcards
      from record_access.grants where membership_id = m.id
    ) counts where m.${m.organization_id} = ${organization}`.execute(trx)
  const granted = deps.registry.entries.filter(({ model }) => model.recordGrants?.actions.length)
  const members = rows.map(({ app, global, ...counts }) => {
    const roles = effectiveRoles(globalRoles(global), parseAppRoles(app))
    const full = granted.every(({ model }) => model.recordGrants!.actions.every((action) =>
      deps.accessOptions.roles!.holds!({ roles }, `${model.name}.${action}`, model)))
    return { ...counts, full }
  })
  // A manager may have grants to revoke even where the resource is absent from their navigation.
  const paths = granted.flatMap((entry) => grantPath(entry, deps.registry.find))
  const resources = [...new Set(paths)].map(({ name, model }) => {
    const actions = model.recordGrants?.actions ?? []
    const labels = Object.fromEntries(actions.flatMap((action) => model.actionCapabilities?.[action] ? [[action, model.actionCapabilities[action]]] : []))
    const field = model.recordGrants?.parent
    const parent = field ? model.fields[field]!.relation!.resource : undefined
    return { name, parent, actions, labels, plural: deps.views.find((view) => view.resource === name)?.names?.plural }
  })
  return { members, resources }
}

type Input = {
  memberId: string
  branch: Right
  fields: string[]
  afterKey?: Key
  pick?: { filter?: string; pageToken?: string }
}

type Group = { key: Key; actions: { name: string; delegable: boolean }[]; below: number; allBelow: string[] }
const size = 20

// One level of stored selectors. Keep overlapping named and wildcard grants separate so each can be revoked.
const groups = async (trx: Db, { member, organization }: Manager, input: Input, keys?: Key[]) => {
  const index = input.branch.length
  const key = sql`g."right" -> ${sql.lit(index)}`
  const direct = sql`jsonb_array_length(g."right") = ${index + 2}`
  const conditions = input.branch.map((part, i) => sql`g."right" -> ${sql.lit(i)} = ${JSON.stringify(part)}::jsonb`)
  if (keys) conditions.push(sql`${key} in (${sql.join(keys.map((k) => sql`${JSON.stringify(k)}::jsonb`))})`)
  else if (input.afterKey !== undefined) conditions.push(sql`${key} <> ${star} and ${key} > ${JSON.stringify(input.afterKey)}::jsonb`)
  const { rows } = await sql<Group>`
    select ${key} as key,
      coalesce(jsonb_agg(jsonb_build_object('name', substr(g."right" ->> -1, 8), 'delegable', g.delegable))
        filter (where ${direct}), '[]') as actions,
      count(distinct (g."right" - -1)) filter (where not (${direct}) and g."right" -> -2 <> ${star})::int as below,
      coalesce(array_agg(distinct g."right" ->> -3) filter (where not (${direct}) and g."right" -> -2 = ${star}), '{}') as "allBelow"
    from record_access.grants g join ${member} m on m.id = g.membership_id
    where m.${member.columns.organization_id} = ${organization} and g.membership_id = ${input.memberId}
      and ${sql.join(conditions, sql` and `)}
    group by ${key} order by (${key} = ${star}) desc, ${key} limit ${size + 1}`.execute(trx)
  return rows
}

// Project the write gate for this page using the same role check and selector variants as authorize.
const actionHints = async (trx: Db, deps: Deps, caller: Manager, path: Path, { memberId, branch: prefix }: Input, keys: Key[]) => {
  const entry = path.at(-1)!
  const actions = entry.model.recordGrants?.actions ?? []
  if (!actions.length || !keys.length) return []
  const names = [...actions, '*']
  const parts = prefix.filter((_, i) => i % 2).map((part) => sql`${JSON.stringify(part)}::jsonb`)
  const checks = names.map((action) => {
    if (deps.accessOptions.roles!.holds!(caller.user, `${entry.name}.${action}`, entry.model)) return sql`true`
    const wanted = variants(path, [...parts, sql`node.value`], action)
    return sql`exists (select from record_access.grants where membership_id = ${caller.actor} and delegable and "right" in (${wanted}))`
  })
  // Show matching grants on broader selectors without turning them into individual ticks.
  const broader = actions.map((action) => variants(path, [...parts, sql`node.value`], action))
  const same = sql`${JSON.stringify(prefix)}::jsonb || jsonb_build_array(node.value)`
  const { member, organization } = caller
  const { rows } = await sql<{ allowed: boolean[]; fromAll: Right[] }>`select array[${sql.join(checks)}] as allowed,
    (select coalesce(jsonb_agg(g."right" order by g."right"), '[]') from record_access.grants g
      join ${member} m on m.id = g.membership_id
      where g.membership_id = ${memberId} and m.${member.columns.organization_id} = ${organization}
      and g."right" in (${sql.join(broader, sql` union all `)}) and (g."right" - -1) <> (${same})) as "fromAll"
    from jsonb_array_elements(${JSON.stringify(keys)}::jsonb) with ordinality node order by node.ordinality`.execute(trx)
  return rows.map(({ allowed, fromAll }) => ({ allowed: names.filter((_, i) => allowed[i]), fromAll }))
}

export const readBranch = async (trx: Db, deps: Deps, caller: Manager, session: Session, input: Input) => {
  const prefix = input.branch
  const name = prefix.at(-1)
  const entry = typeof name === 'string' && deps.registry.find(name)
  if (!entry || !deps.registry.entries.some((item) => item.model.recordGrants && grantPath(item, deps.registry.find).includes(entry))) {
    throw badRequest('invalid-path', 'Name a grant resource')
  }
  const path = grantPath(entry, deps.registry.find)
  if (prefix.length !== path.length * 2 - 1 || path.some((item, i) => item.name !== prefix[i * 2])) {
    throw badRequest('invalid-path', 'Name each parent in order')
  }
  const parents = path.slice(0, -1).map((item, i) => prefix[i * 2 + 1] === '*' ? undefined : namedKey(item, prefix[i * 2 + 1]))
  const { pick } = input
  const held = pick ? [] : await groups(trx, caller, input)
  const page = held.slice(0, size)
  const named = page.flatMap(({ key }) => key === '*' ? [] : [namedKey(entry, key)])
  const reader = { ...inOneOrganization(session), user: caller.user, memberships: undefined }
  const local = { ...deps, db: trx }
  const access = await requestAccess(local, entry, reader)
  const records = new Map<string, Record<string, unknown>>()
  let nextPageToken: string | undefined
  const picked: Key[] = []
  const parentVisible = !entry.model.recordGrants?.parent || !!access.model.recordGrants?.parent
  if ((pick ? parentVisible : named.length) && access.resolved.operations.list && access.resolved.operations.read) {
    // Keep the list's field, row and parent rules. Keys need not be public filter fields.
    const within = inKeyQuery(entry.model.primaryKey[0]!, () => {
      if (!pick) {
        const tuples = named.map((parts) => sql`(${sql.join(parts)})`)
        return sql<SqlBool>`(${sql.join(primary(entry, 't'))}) in (${sql.join(tuples)})`
      }
      const { tables, conditions } = branch(path, caller.organization, true)
      conditions.push(...namedConditions(path, parents))
      if (path.length > 1) return sql<SqlBool>`exists (select from ${sql.join(tables.slice(0, -1))} where ${sql.join(conditions, sql` and `)})`
      return conditions.length ? sql<SqlBool>`${sql.join(conditions, sql` and `)}` : sql<SqlBool>`true`
    })
    const { body } = await listRecords(local, entry, reader, {
      fields: [...new Set([...entry.model.primaryKey, ...input.fields])], page_size: size, estimate: false, etag: false,
      filter: pick?.filter, page_token: pick?.pageToken,
    }, undefined, false, within)
    for (const row of body.items) {
      const parts = entry.model.primaryKey.map((field) => (row as Record<string, string | number>)[field]!)
      const key = parts.length === 1 ? parts[0]! : parts
      if (key === '*') continue
      records.set(JSON.stringify(key), row)
      picked.push(key)
    }
    nextPageToken = body.next_page_token || undefined
  }
  if (pick) {
    const keys = pick.pageToken ? picked : ['*', ...picked]
    const existing = keys.length ? await groups(trx, caller, input, keys) : []
    const byKey = new Map(existing.map((group) => [JSON.stringify(group.key), group]))
    for (const key of keys) page.push(byKey.get(JSON.stringify(key)) ?? { key, actions: [], below: 0, allBelow: [] })
  }
  const hints = await actionHints(trx, deps, caller, path, input, page.map(({ key }) => key))
  return {
    nodes: page.map((group, i) => ({ ...group, record: records.get(JSON.stringify(group.key)), ...(hints[i] ?? { allowed: [], fromAll: [] }) })),
    ...(held.length > size && { nextKey: page.at(-1)!.key }),
    ...(pick && nextPageToken && { nextPageToken }),
  }
}
