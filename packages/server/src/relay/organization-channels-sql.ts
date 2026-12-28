import { sql } from 'kysely'
import { quoteIdent, tableSql } from '../changes/capture-sql'
import type { TenantValue } from '../types'
import type { ListedModel } from './relay-models'

type Row = { resource: string; channel: string; organization: string }

// A field's column, qualified by the table's alias in a query that joins another relation.
const column = (listed: ListedModel, field: string, alias?: string) => sql.raw(`${alias ? `${alias}.` : ''}${quoteIdent(listed.model.fields[field]!.column)}`)

const appTenant = (listed: ListedModel, tenant: TenantValue | undefined) => {
  if (listed.tenant === undefined) return sql`true`
  const field = column(listed, listed.tenant)
  return tenant === undefined ? sql`${field} is null` : sql`${field} = ${tenant}`
}

/** The shared channels of an app, optionally kept to its configured or pinned tenant. */
export const appChannels = (resources: ReadonlyArray<[string, ListedModel]>, group: string, tenant: TenantValue | undefined, keys?: ReadonlyMap<string, readonly string[]>) =>
  sql<Row>`${sql.join(
    resources.map(([resource, listed]) => {
      const selected = keys ? sql`and ${column(listed, listed.model.primaryKey[0]!)} = any(${keys.get(resource)})` : sql``
      return sql`${select(resource, listed, sql.val(group))} where ${open(listed)} and ${appTenant(listed, tenant)} ${selected}`
    }),
    sql` union all `,
  )}`

/** A page of records that can have been shared, including a record that became private before a user's removal ran. */
export const appFormerChannels = (listed: ListedModel, tenant: TenantValue | undefined, after: string | undefined, limit: number) => {
  const key = column(listed, listed.model.primaryKey[0]!, 'c')
  const next = after === undefined ? sql`` : sql`and ${key} > ${after}`
  return sql<{ channel: string }>`select ${key}::text as channel from ${sql.raw(tableSql(listed.model))} c
    where ${appTenant(listed, tenant)} ${next} order by ${key} limit ${limit}`
}

// A record whose members field is null, and not soft-deleted, reaches its organization.
const open = (listed: ListedModel) => {
  const deleted = listed.model.softDelete
  return deleted === undefined ? sql`${column(listed, listed.field)} is null` : sql`${column(listed, listed.field)} is null and ${column(listed, deleted)} is null`
}

const select = (resource: string, listed: ListedModel, organization: ReturnType<typeof sql>) =>
  sql`select ${resource}::text as resource, ${column(listed, listed.model.primaryKey[0]!)}::text as channel, ${organization}::text as organization from ${sql.raw(tableSql(listed.model))}`

/** The channels of these resources' records in these organizations that reach the whole organization, by the tenant column's index. */
export const organizationChannels = (resources: ReadonlyArray<[string, ListedModel]>, organizations: readonly string[]) =>
  sql<Row>`${sql.join(
    resources.map(([resource, listed]) => {
      const field = column(listed, listed.tenant!)
      return sql`${select(resource, listed, field)} where ${field} = any(${organizations}) and ${open(listed)}`
    }),
    sql` union all `,
  )}`

// A record (`c`) that lists the person now, and is not soft-deleted, keeps them; an organization-wide one lists nobody.
const lists = (listed: ListedModel) => {
  const named = sql`${column(listed, listed.field, 'c')}::jsonb @> jsonb_build_array(p."user")`
  const deleted = listed.model.softDelete
  return deleted === undefined ? named : sql`${named} and ${column(listed, deleted, 'c')} is null`
}

/**
 * For each person who left an organization, the channels of its records that do not list them now: those that reach
 * the organization, and those that may have reached it while they were in it, such as one that stopped reaching it
 * before the person's move ran, whose own change then moved only the members it read.
 */
export const departedChannels = (resources: ReadonlyArray<[string, ListedModel]>, pairs: ReadonlyArray<{ organization: string; user: string }>) => {
  const organizations = pairs.map((pair) => pair.organization)
  const users = pairs.map((pair) => pair.user)
  return sql<{ resource: string; channel: string; user: string }>`${sql.join(
    resources.map(
      ([resource, listed]) =>
        sql`select ${resource}::text as resource, ${column(listed, listed.model.primaryKey[0]!, 'c')}::text as channel, p."user" from ${sql.raw(tableSql(listed.model))} as c
          join unnest(${organizations}::text[], ${users}::text[]) as p (organization, "user") on ${column(listed, listed.tenant!, 'c')}::text = p.organization
          where ${column(listed, listed.tenant!, 'c')} = any(${[...new Set(organizations)]}) and not coalesce(${lists(listed)}, false)`,
    ),
    sql` union all `,
  )}`
}

/** Of these organizations, those with a record of these resources that reaches the whole organization. */
export const organizationsReached = (resources: ReadonlyArray<[string, ListedModel]>, organizations: readonly string[]) =>
  sql<{ organization: string }>`select distinct organization from (${organizationChannels(resources, organizations)}) as reached`
