import { describe, expect, it } from 'vitest'
import { sql } from 'kysely'
import { checkFilter, f, resource, where } from '@protobase/schema'
import { compiled } from '../../../test-support/compile-sql'
import { parentCondition, readConditions } from './read-conditions'
import { scopeOfAny, type Scope } from './scope'

const channels = resource('channels').table('chat.channels')
  .fields({ id: f.integer(), tenant_id: f.integer(), member_ids: f.json().filterable(), deleted_at: f.timestamp().optional() })
  .primaryKey((r) => r.id).tenant((r) => r.tenant_id).softDelete((r) => r.deleted_at).toModel()
const messages = resource('messages').table('messages')
  .fields({ id: f.integer(), channel_id: f.relation('channels'), thread_id: f.relation('channels').optional() })
  .primaryKey((r) => r.id).toModel()
const members = checkFilter(channels, where.has('member_ids', 'alice'))
if (!members.ok) throw new Error('The test filter does not check')
const parent = { model: channels, key: channels.fields.id!, scope: { tenantValue: 7, rowFilter: members.filter } }

const text = (condition: ReturnType<typeof parentCondition>) => compiled(sql`${condition}`)

describe('parentCondition of a related() term', () => {
  const searched = resource('channels').table('channels').fields({ id: f.integer(), name: f.text(), code: f.text() }).primaryKey((r) => r.id).search((r) => [r.name, r.code]).toModel()
  const visible = { ...searched, search: ['name'] }
  const term = (filter?: ReturnType<typeof checkFilter>) => ({
    field: messages.fields.thread_id!,
    parent: { model: searched, key: searched.fields.id!, scope: {} },
    related: { model: visible, ...(filter?.ok && { filter: filter.filter }) },
  })

  it('does not keep a null relation', () => {
    expect(text(parentCondition(term())).sql).toBe('"t"."thread_id" in (select "t"."id" from "channels" as "t")')
  })

  it('reads its subfilter as the caller sees the resource, so a search stays off hidden fields', () => {
    const { sql: query, parameters } = text(parentCondition(term(checkFilter(visible, where.search('x')))))
    expect(query).toContain('"t"."name"')
    expect(query).not.toContain('"t"."code"')
    expect(parameters).toEqual(['%x%'])
  })
})

describe('parentCondition of a negated or across-tenants related() term', () => {
  const field = messages.fields.thread_id!
  const related = { model: channels }

  it('keeps the rows no record holds the key of, a null one too, as a join', () => {
    expect(text(parentCondition({ field, parent: { model: channels, key: channels.fields.id!, scope: { tenantValue: 7 } }, related: { ...related, negated: true } })).sql).toBe(
      'not exists (select from (select "t"."id" from "chat"."channels" as "t" where "t"."deleted_at" is null and "t"."tenant_id" = $1) as p(k) where p.k = "t"."thread_id")',
    )
  })

  it("reads each tenant's records by the caller's scope there, for that tenant's rows alone", () => {
    const inTenant = (value: number, scope = {}) => ({ value, read: { field, parent: { model: channels, key: channels.fields.id!, scope: { tenantValue: value, ...scope } }, related } })
    const across = { tenant: channels.fields.tenant_id!, reads: [inTenant(7), inTenant(8, { rowFilter: members.filter })] }
    const { sql: query, parameters } = text(parentCondition({ ...inTenant(7).read, related: { ...related, across } }))
    expect(query).toBe(
      'exists (select from (select s.k, 0 from (select "t"."id" from "chat"."channels" as "t" where "t"."deleted_at" is null and "t"."tenant_id" = $1) as s(k)'
      + ' union all select s.k, 1 from (select "t"."id" from "chat"."channels" as "t" where "t"."deleted_at" is null and "t"."tenant_id" = $2 and ("t"."member_ids"::jsonb ? $3)) as s(k)) as p(k, o)'
      + ' where p.k = "t"."thread_id" and p.o = case "t"."tenant_id" when $4 then 0 when $5 then 1 end)',
    )
    expect(parameters).toEqual([7, 8, 'alice', 7, 8])
  })
})

describe('parentCondition', () => {
  it("keeps the rows whose parent is inside the caller's scope on it, by one subquery on its key", () => {
    const { sql: query, parameters } = text(parentCondition({ field: messages.fields.channel_id!, parent }))
    expect(query).toBe('"t"."channel_id" in (select "t"."id" from "chat"."channels" as "t" where "t"."deleted_at" is null and "t"."tenant_id" = $1 and ("t"."member_ids"::jsonb ? $2))')
    expect(parameters).toEqual([7, 'alice'])
  })

  it('keeps the rows naming no parent when the relation is nullable', () => {
    expect(text(parentCondition({ field: messages.fields.thread_id!, parent })).sql).toMatch(/^\("t"\."thread_id" is null or "t"\."thread_id" in \(select /)
  })

  it('keeps no row naming a parent when the caller reads none', () => {
    expect(text(parentCondition({ field: messages.fields.channel_id! })).sql).toBe('false')
    expect(text(parentCondition({ field: messages.fields.thread_id! })).sql).toBe('("t"."thread_id" is null or false)')
  })

  it("follows the parent's own parents inside its subquery", () => {
    // A parent of the channel that the caller reads none of
    const nested = { ...parent, scope: { ...parent.scope, parents: [{ field: messages.fields.channel_id! }] } }
    expect(text(parentCondition({ field: messages.fields.channel_id!, parent: nested })).sql).toMatch(/ and false\)$/)
  })
})

describe('readConditions', () => {
  it('is empty for a table nothing narrows', () => {
    expect(readConditions(messages)).toEqual([])
  })
})

describe('readConditions of a scope beyond one tenant', () => {
  const conditions = (scope: Scope) => compiled(sql`${sql.join(readConditions(channels, scope), sql` and `)}`)
  const every: Scope = { everyTenant: true }

  it('names no tenant for every one, and still refuses a missing scope', () => {
    expect(conditions(every).sql).toBe('"t"."deleted_at" is null')
    expect(() => readConditions(channels, {})).toThrow('tenant-scoped')
  })

  it('keeps to the rows of any of its scopes, each with its own filter', () => {
    const { sql: query, parameters } = conditions(scopeOfAny([{ tenantValue: 7 }, { everyTenant: true, rowFilter: members.filter }]))
    expect(query).toMatch(/^"t"."deleted_at" is null and \(\("t"."tenant_id" = \$1\) or \(.*member_ids.*\)\)$/)
    expect(parameters[0]).toBe(7)
  })

  it('is the scope that keeps nothing out when one does', () => {
    expect(scopeOfAny([{ tenantValue: 7, rowFilter: members.filter }, every])).toBe(every)
    expect(scopeOfAny([{ tenantValue: 7 }])).toEqual({ tenantValue: 7 })
  })

  it('reads a related() term in every tenant for the rows no other read names', () => {
    const read = (scope: Scope) => ({ field: messages.fields.channel_id!, parent: { model: channels, key: channels.fields.id!, scope }, related: { model: channels } })
    const across = { tenant: channels.fields.tenant_id!, reads: [{ value: 7, read: read({ tenantValue: 7 }) }, { read: read(every) }] }
    const { sql: query, parameters } = text(parentCondition({ ...read({ tenantValue: 7 }), related: { model: channels, across } }))
    expect(query).toContain('p.o = case "t"."tenant_id" when $2 then 0 else -1 end')
    expect(parameters).toEqual([7, 7])
  })

  it('reads every row by the same keys when no read names a tenant', () => {
    const read = (scope: Scope) => ({ field: messages.fields.channel_id!, parent: { model: channels, key: channels.fields.id!, scope }, related: { model: channels } })
    const across = { tenant: channels.fields.tenant_id!, reads: [{ read: read(every) }, { read: read({ tenantValues: [], withoutTenant: true }) }] }
    const { sql: query } = text(parentCondition({ ...read(every), related: { model: channels, across } }))
    expect(query).toMatch(/select s\.k, -1 from .* union all select s\.k, -1 from /)
    expect(query).toMatch(/ as p\(k, o\) where p\.k = "t"\."channel_id"\)$/)
  })
})

describe('rows of no tenant', () => {
  const conditions = (scope: Scope) => compiled(sql`${sql.join(readConditions({ ...channels, softDelete: undefined }, scope), sql` and `)}`).sql

  it('are read beside the tenant, those a filter keeps, within the row filter of both', () => {
    expect(conditions({ tenantValue: 7, withoutTenant: true })).toBe('("t"."tenant_id" = $1 or "t"."tenant_id" is null)')
    const kept = conditions({ tenantValue: 7, withoutTenant: members.filter, rowFilter: members.filter })
    expect(kept).toMatch(/^\("t"\."tenant_id" = \$1 or \("t"\."tenant_id" is null and .+\)\) and .*"member_ids"/)
  })

  it('are never read by a scope that does not say so, and alone by one that names no tenant', () => {
    expect(conditions({ tenantValue: 7 })).toBe('"t"."tenant_id" = $1')
    expect(conditions({ tenantValues: [], withoutTenant: true })).toBe('(false or "t"."tenant_id" is null)')
  })
})
