import { describe, expect, it } from 'vitest'
import { compileFilter, inKeyQuery } from './compile-filter'
import { Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler, type CompiledQuery, type DatabaseConnection, type Driver } from 'kysely'
import { checkFilter, f, printFilter, resource, where, type ResourceModel } from '@protobase/schema'
import { compiled } from '../../../test-support/compile-sql'
import { lookupRead } from './linked-read'
import { withLookupRead, type LookupPick } from './lookup-read'
import { relatedPage } from './related-page'
import { sameRowFilter, sameRowPlan } from './same-row-filter'
import type { ParentRead, Scope } from './scope'

const channels = resource('channels').table('channels')
  .fields({ id: f.integer(), tenant_id: f.integer(), name: f.text().filterable().sortable(), deleted_at: f.timestamp().optional() })
  .primaryKey((r) => r.id).tenant((r) => r.tenant_id).softDelete((r) => r.deleted_at).toModel()
const messages = resource('messages').table('messages')
  .fields({ id: f.integer(), tenant_id: f.integer(), body: f.text().filterable(), author: f.text().filterable(), channel_id: f.relation('channels'), thread_id: f.relation('channels').optional(), channel_name: f.text().lookup({ via: 'channel_id', field: 'name' }).filterable().sortable(), deleted_at: f.timestamp().optional() })
  .primaryKey((r) => r.id).tenant((r) => r.tenant_id).softDelete((r) => r.deleted_at).search((r) => [r.body]).toModel()

const checked = (model: ResourceModel, filter: Parameters<typeof checkFilter>[1]) => {
  const result = checkFilter(model, filter)
  if (!result.ok) throw new Error(result.errors[0]!.message)
  return result.filter
}

const channelsParent = { model: channels, key: channels.fields.id!, scope: { tenantValue: 7 } }
const text = (planned: ReturnType<typeof sameRowPlan>, resolved: string[][] = []) => {
  const built = planned!.build(resolved)
  return built && printFilter(built)
}

describe('sameRowPlan', () => {
  it('never seals a mutable access query into a token that could outlive a grant', () => {
    const clause = inKeyQuery('author', () => { throw new Error('must not execute') })
    const rowFilter = checked(messages, where.or(clause, where.eq('author', 'ann')))
    expect(sameRowPlan(messages, { tenantValue: 7, rowFilter }, undefined)).toBeUndefined()
  })

  it('never snapshots a grant through a parent, its own parent or a lookup', () => {
    const rowFilter = checked(channels, where.or(where.eq('name', 'general'), inKeyQuery('name', () => compileFilter(channels, checked(channels, where.eq('name', 'private'))))))
    const parent = { ...channelsParent, scope: { tenantValue: 7, rowFilter } }
    const scope = { tenantValue: 7, parents: [{ field: messages.fields.channel_id!, parent }] }
    expect(sameRowPlan(messages, scope, undefined)).toBeUndefined()
    const thread = { model: messages, key: messages.fields.id!, scope }
    expect(sameRowPlan(messages, { tenantValue: 7, parents: [{ field: messages.fields.thread_id!, parent: thread }] }, undefined)).toBeUndefined()
    const read = lookupRead({ ...parent, value: channels.fields.name!, match: channels.fields.id!, link: messages.fields.channel_id! })
    const model = { ...messages, fields: { ...messages.fields, channel_name: withLookupRead(messages.lookups!.channel_name!, read) } }
    expect(sameRowPlan(model, { tenantValue: 7 }, checked(model, where.eq('channel_name', 'general')))).toBeUndefined()
  })

  it('refuses to freeze a grant-dependent lookup order only when it selects a page of related records', () => {
    const rowFilter = checked(channels, inKeyQuery('name', () => compileFilter(channels, checked(channels, where.eq('name', 'private')))))
    const read = lookupRead({ model: channels, scope: { tenantValue: 7, rowFilter }, value: channels.fields.name!, match: channels.fields.id!, link: messages.fields.channel_id! })
    const model = { ...messages, fields: { ...messages.fields, channel_name: withLookupRead(messages.lookups!.channel_name!, read) } }
    const parent = { model: messages, key: messages.fields.channel_id!, scope: { tenantValue: 7 } }
    const plan = (limit?: number) => {
      const page = relatedPage(model, { sort: [['channel_name', 'asc']], limit })
      const parents = [{ field: channels.fields.id!, parent, related: { model, page } }]
      return sameRowPlan(channels, { tenantValue: 7, parents }, undefined)
    }
    expect(plan(1)).toBeUndefined()
    expect(plan()!.subqueries.map((query) => compiled(query).sql)).toEqual([
      'select "t"."channel_id" from "messages" as "t" where "t"."deleted_at" is null and "t"."tenant_id" = $1',
    ])
  })

  describe('a selected lookup that picks a message', () => {
    const field = resource('channels').table('channels').fields({
      id: f.integer(), latest: f.text().lookup({ from: 'messages', via: 'channel_id', field: 'body', sort: ['id desc'] }),
    }).primaryKey((r) => r.id).toModel().lookups!.latest!
    const rowFilter = checked(channels, inKeyQuery('name', () => compileFilter(channels, checked(channels, where.eq('name', 'private')))))
    const scope = { tenantValue: 7, rowFilter }
    const parents = [{ field: messages.fields.channel_id!, parent: { ...channelsParent, scope } }]
    const read = lookupRead({ model: channels, scope, value: channels.fields.name!, match: channels.fields.id!, link: messages.fields.channel_id! })
    const channel = withLookupRead(messages.lookups!.channel_name!, read)
    const linked = { ...messages, fields: { ...messages.fields, channel_name: channel } }
    const filter = checked(linked, where.eq('channel_name', 'general'))
    const plan = (criteria: Partial<LookupPick>, fields = ['latest']) => {
      const pick = { filter: { parents: [] }, prefer: [], sort: [], rows: [], ...criteria }
      const latest = lookupRead({ model: linked, scope: { tenantValue: 7 }, value: messages.fields.body!, match: messages.fields.channel_id!, link: channels.fields.id!, pick })
      const model = { ...channels, fields: { ...channels.fields, latest: withLookupRead(field, latest) } }
      return sameRowPlan(model, { tenantValue: 7 }, undefined, fields)
    }

    it('checks a lookup in the filter', () => expect(plan({ filter: { filter, parents: [] } })).toBeUndefined())
    it('checks the filter’s parents', () => expect(plan({ filter: { parents } })).toBeUndefined())
    it('checks a lookup in a preference', () => expect(plan({ prefer: [{ filter, parents: [] }] })).toBeUndefined())
    it('checks a preference’s parents', () => expect(plan({ prefer: [{ parents }] })).toBeUndefined())
    it('checks the lookup fields used to sort', () => expect(plan({ sort: [{ field: channel, direction: 'asc' }] })).toBeUndefined())
    it('keeps grant-free picks and unselected fields eligible', () => {
      expect(plan({ sort: [{ field: messages.fields.id!, direction: 'desc' }] })!.subqueries).toEqual([])
      expect(plan({ filter: { parents } }, ['id'])!.subqueries).toEqual([])
    })
  })

  it('keeps a negated query through checking and refuses a copy that lost it', () => {
    const clause = inKeyQuery('author', () => { throw new Error('original predicate') })
    const rule = checked(messages, where.not(clause))
    expect(() => compileFilter(messages, rule)).toThrow('original predicate')
    expect(sameRowPlan(messages, { tenantValue: 7, rowFilter: rule }, undefined)).toBeUndefined()
    for (const rowFilter of [structuredClone(rule), JSON.parse(JSON.stringify(rule))]) {
      expect(() => compileFilter(messages, rowFilter)).toThrow('lost its key query')
      expect(() => sameRowPlan(messages, { tenantValue: 7, rowFilter }, undefined)).toThrow('lost its key query')
    }
  })

  it('keeps the soft delete, the tenant, the row filter and the filter as they are, reading nothing', () => {
    const planned = sameRowPlan(messages, { tenantValue: 7, rowFilter: checked(messages, where.eq('author', 'ann')) }, checked(messages, where.eq('body', 'hi')))
    expect(planned!.subqueries).toEqual([])
    expect(text(planned)).toBe('isNull(deleted_at) AND in(tenant_id, 7) AND author = "ann" AND body = "hi"')
  })

  it('keeps every tenant of a read across tenants', () => {
    expect(text(sameRowPlan(messages, { tenantValues: [7, 8] }, undefined))).toBe('isNull(deleted_at) AND in(tenant_id, 7, 8)')
  })

  it('is undefined for a read that keeps no row out', () => {
    const plain = resource('notes').table('notes').fields({ id: f.integer() }).primaryKey((r) => r.id).toModel()
    expect(text(sameRowPlan(plain, undefined, undefined))).toBeUndefined()
  })

  it("resolves a parent the caller must read to the keys they read, by its subquery", () => {
    const planned = sameRowPlan(messages, { tenantValue: 7, parents: [{ field: messages.fields.channel_id!, parent: channelsParent }] }, undefined)
    expect(compiled(planned!.subqueries[0]!)).toEqual({ sql: 'select "t"."id" from "channels" as "t" where "t"."deleted_at" is null and "t"."tenant_id" = $1', parameters: [7] })
    expect(text(planned, [['1', '2']])).toBe('isNull(deleted_at) AND in(tenant_id, 7) AND in(channel_id, 1, 2)')
  })

  it('narrows a parent to the keys the filter fixes it to, and drops it where the filter keeps it null', () => {
    const posts = resource('posts').table('posts')
      .fields({ id: f.integer(), tenant_id: f.integer(), channel_id: f.relation('channels').filterable(), thread_id: f.relation('channels').optional().filterable(), deleted_at: f.timestamp().optional() })
      .primaryKey((r) => r.id).tenant((r) => r.tenant_id).softDelete((r) => r.deleted_at).toModel()
    const parents = [{ field: posts.fields.channel_id!, parent: channelsParent }, { field: posts.fields.thread_id!, parent: channelsParent }]
    const planned = sameRowPlan(posts, { tenantValue: 7, parents }, checked(posts, where.and(where.eq('channel_id', 2), where.isNull('thread_id'))))
    expect(planned!.subqueries).toHaveLength(1)
    expect(text(planned, [['1', '2']])).toBe('isNull(deleted_at) AND in(tenant_id, 7) AND (channel_id = 2 AND isNull(thread_id)) AND in(channel_id, 2) AND isNull(thread_id)')
    expect(text(planned, [['1']])).toBe('isNull(deleted_at) AND in(tenant_id, 7) AND (channel_id = 2 AND isNull(thread_id)) AND isNull(id) AND isNull(thread_id)')
  })

  it('narrows a parent by its keys as Postgres writes them, and not at all by a key it cannot spell so', () => {
    const posts = resource('posts').table('posts').fields({ id: f.integer(), channel_id: f.relation('channels').filterable() }).primaryKey((r) => r.id).toModel()
    const parents = (parent: ParentRead['parent']) => [{ field: posts.fields.channel_id!, parent: parent! }]
    const narrowed = (parent: ParentRead['parent'], filter: Parameters<typeof checkFilter>[1], keys: string[]) => text(sameRowPlan(posts, { parents: parents(parent) }, checked(posts, filter)), [keys])!.split(' AND ').at(-1)
    expect(narrowed(channelsParent, where.eq('channel_id', '02'), ['1', '2'])).toBe('in(channel_id, 2)')
    expect(narrowed({ ...channelsParent, items: 'bigint' }, where.in('channel_id', ['9007199254740993']), ['9007199254740993'])).toBe('in(channel_id, 9007199254740993)')
    const rooms = resource('rooms').table('rooms').fields({ id: f.uuid() }).primaryKey((r) => r.id).toModel()
    const uuid = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11'
    expect(narrowed({ model: rooms, key: rooms.fields.id!, scope: {} }, where.eq('channel_id', uuid.toUpperCase()), [uuid, 'b0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11'])).toBe(`in(channel_id, "${uuid}")`)
    expect(narrowed(channelsParent, where.eq('channel_id', '2.0'), ['1', '2'])).toBe('in(channel_id, 1, 2)')
  })

  it('keeps the rows naming no parent of a nullable relation, and none when no parent is read', () => {
    const planned = sameRowPlan(messages, { tenantValue: 7, parents: [{ field: messages.fields.thread_id!, parent: channelsParent }] }, undefined)
    expect(text(planned, [[]])).toBe('isNull(deleted_at) AND in(tenant_id, 7) AND (isNull(thread_id) OR isNull(id))')
    expect(text(sameRowPlan(messages, { tenantValue: 7, parents: [{ field: messages.fields.channel_id! }] }, undefined))).toBe('isNull(deleted_at) AND in(tenant_id, 7) AND isNull(id)')
  })

  it('resolves a lookup term to the links of the records that hold it, and its emptiness to the others', () => {
    const read = lookupRead({ model: channels, scope: { tenantValue: 7 }, value: channels.fields.name!, match: channels.fields.id!, link: messages.fields.channel_id! })
    const model: ResourceModel = { ...messages, fields: { ...messages.fields, channel_name: withLookupRead(messages.lookups!.channel_name!, read) } }
    const planned = sameRowPlan(model, { tenantValue: 7 }, checked(model, where.or(where.eq('channel_name', 'general'), where.isNull('channel_name'))))
    expect(planned!.subqueries.map((query) => compiled(query).sql)).toEqual([
      'select "t"."id" from "channels" as "t" where "t"."deleted_at" is null and "t"."tenant_id" = $1 and "t"."name" = $2',
      'select "t"."id" from "channels" as "t" where "t"."deleted_at" is null and "t"."tenant_id" = $1 and "t"."name" is not null',
    ])
    expect(text(planned, [['3'], ['3', '4']])).toBe('isNull(deleted_at) AND in(tenant_id, 7) AND (in(channel_id, 3) OR NOT in(channel_id, 3, 4))')
  })

  it('keeps a row whose nullable link names no record when it negates a lookup', () => {
    const read = lookupRead({ model: channels, scope: { tenantValue: 7 }, value: channels.fields.name!, match: channels.fields.id!, link: messages.fields.thread_id! })
    const model: ResourceModel = { ...messages, fields: { ...messages.fields, channel_name: withLookupRead(messages.lookups!.channel_name!, read) } }
    const planned = sameRowPlan(model, { tenantValue: 7 }, checked(model, where.isNull('channel_name')))
    expect(text(planned, [['3']])).toBe('isNull(deleted_at) AND in(tenant_id, 7) AND (isNull(thread_id) OR NOT in(thread_id, 3))')
    expect(text(planned, [[]])).toBe('isNull(deleted_at) AND in(tenant_id, 7) AND NOT isNull(id)')
  })

  it('keeps a related() term on a nullable field to no row when the caller reads none of its records', () => {
    const term = { field: messages.fields.thread_id!, related: { model: channels } }
    expect(text(sameRowPlan(messages, { tenantValue: 7, parents: [term] }, undefined))).toBe('isNull(deleted_at) AND in(tenant_id, 7) AND isNull(id)')
  })

  it('keeps a NOT related() term to the rows whose field holds none of its keys, a null one too', () => {
    const term = (field: ParentRead['field']): ParentRead => ({ field, parent: channelsParent, related: { model: channels, negated: true } })
    const kept = (field: ParentRead['field'], keys: string[]) => text(sameRowPlan(messages, { tenantValue: 7, parents: [term(field)] }, undefined), [keys])
    expect(kept(messages.fields.channel_id!, ['1', '2'])).toBe('isNull(deleted_at) AND in(tenant_id, 7) AND NOT in(channel_id, 1, 2)')
    expect(kept(messages.fields.channel_id!, [])).toBe('isNull(deleted_at) AND in(tenant_id, 7) AND NOT isNull(id)')
    expect(kept(messages.fields.thread_id!, ['1'])).toBe('isNull(deleted_at) AND in(tenant_id, 7) AND (isNull(thread_id) OR NOT in(thread_id, 1))')
  })

  it("ties each tenant's keys of a related() term to that tenant's rows", () => {
    const own = (tenantValue: number): ParentRead => ({ field: messages.fields.channel_id!, parent: { ...channelsParent, scope: { tenantValue } }, related: { model: channels } })
    const across = { tenant: messages.fields.tenant_id!, reads: [7, 8].map((value) => ({ value, read: own(value) })) }
    const planned = sameRowPlan(messages, { tenantValues: [7, 8], parents: [{ ...own(7), related: { model: channels, across } }] }, undefined)
    expect(planned!.subqueries).toHaveLength(2)
    expect(text(planned, [['1'], ['2']])).toBe('isNull(deleted_at) AND in(tenant_id, 7, 8) AND ((in(tenant_id, 7) AND in(channel_id, 1)) OR (in(tenant_id, 8) AND in(channel_id, 2)))')
  })

  it('matches a text tenant exactly, a * in it too', () => {
    const notes = resource('notes').table('notes').fields({ id: f.integer(), org: f.text() }).primaryKey((r) => r.id).tenant((r) => r.org).toModel()
    expect(text(sameRowPlan(notes, { tenantValue: 'acme*' }, undefined))).toBe('in(org, "acme*")')
  })

  it('cannot keep a search over a lookup field to the row', () => {
    const searched = { ...messages, fields: { ...messages.fields, channel_name: messages.lookups!.channel_name! }, search: ['channel_name'] }
    expect(sameRowPlan(searched, { tenantValue: 7 }, checked(messages, where.search('x')))).toBeUndefined()
  })
})

// A database answering every query with this one row.
const answering = (row: Record<string, unknown>, queries: CompiledQuery[]) => {
  const connection: DatabaseConnection = {
    executeQuery: async (query) => (queries.push(query), { rows: [row] as never[] }),
    streamQuery: () => { throw new Error('Not implemented: the test database streams nothing') },
  }
  const driver: Driver = { init: async () => {}, acquireConnection: async () => connection, beginTransaction: async () => {}, commitTransaction: async () => {}, rollbackTransaction: async () => {}, releaseConnection: async () => {}, destroy: async () => {} }
  return new Kysely<any>({ dialect: { createAdapter: () => new PostgresAdapter(), createDriver: () => driver, createIntrospector: (db) => new PostgresIntrospector(db), createQueryCompiler: () => new PostgresQueryCompiler() } })
}

describe('sameRowFilter', () => {
  const scope: Scope = { tenantValue: 7, parents: [{ field: messages.fields.channel_id!, parent: channelsParent }] }

  it('reads every subquery in one statement, as text arrays without nulls', async () => {
    const queries: CompiledQuery[] = []
    const filter = await sameRowFilter(answering({ s0: ['5'] }, queries), messages, scope, undefined)
    expect(queries.map((query) => query.sql)).toEqual(['select array(select v::text from (select "t"."id" from "channels" as "t" where "t"."deleted_at" is null and "t"."tenant_id" = $1) as s(v) where v is not null) as "s0"'])
    expect(filter && printFilter(filter)).toBe('isNull(deleted_at) AND in(tenant_id, 7) AND in(channel_id, 5)')
  })

  it('reads nothing without a subquery, and answers false when the read cannot be kept to the row', async () => {
    const queries: CompiledQuery[] = []
    const db = answering({}, queries)
    expect(await sameRowFilter(db, messages, { tenantValue: 7 }, undefined)).toBeTruthy()
    const searched = { ...messages, fields: { ...messages.fields, channel_name: messages.lookups!.channel_name! }, search: ['channel_name'] }
    expect(await sameRowFilter(db, searched, { tenantValue: 7 }, checked(messages, where.search('x')))).toBe(false)
    expect(queries).toEqual([])
  })

  it('has no plan for a read of every tenant, which gets no live token', () => {
    expect(sameRowPlan(messages, { everyTenant: true }, undefined)).toBeUndefined()
    expect(sameRowPlan(messages, { anyOf: [{ tenantValue: 7 }, { everyTenant: true }] }, undefined)).toBeUndefined()
  })
})
