import { describe, expect, it } from 'vitest'
import { f, resource, type CheckedFilter } from '@protobase/schema'
import { uncoveredColumns } from './index-coverage'
import type { TableIndexes } from './table-indexes'
import type { Scope } from './scope'

const messages = resource('messages').table('messages')
  .fields({ id: f.integer(), channel_id: f.relation('channels'), tenant_id: f.integer() })
  .primaryKey((r) => r.id).tenant((r) => r.tenant_id).toModel()
const scope = { tenantValue: 1, parents: [{ field: messages.fields.channel_id! }] }
const btree = (...columns: string[]) => ({ name: columns.join('_'), method: 'btree', partial: false, keys: columns.map((column) => ({ column, definition: column, opclass: 'int4_ops' })) })
const table = (...indexes: ReturnType<typeof btree>[]): TableIndexes => ({ kind: 'table', indexes })

describe('uncoveredColumns of a read that keeps to its parents', () => {
  it('needs a btree index serving the relation to the parent', () => {
    expect(uncoveredColumns(messages, table(btree('tenant_id'), btree('id')), {}, scope)).toEqual([{ field: 'channel_id', column: 'channel_id', use: 'parent', need: 'btree', suggestion: 'create index on "messages" ("channel_id")' }])
  })

  it('needs one on the field that names the resource of a parent, which is found by its key', () => {
    const named = { tenantValue: 1, parents: [{ field: messages.fields.id!, among: { of: messages.fields.channel_id!, reads: [] } }] }
    expect(uncoveredColumns(messages, table(btree('tenant_id'), btree('id')), {}, named)).toMatchObject([{ field: 'channel_id', use: 'parent' }])
    expect(uncoveredColumns(messages, table(btree('tenant_id', 'channel_id')), {}, named)).toEqual([])
  })

  it('takes one leading with it, or with the pinned tenant before it', () => {
    expect(uncoveredColumns(messages, table(btree('tenant_id'), btree('channel_id', 'id')), {}, scope)).toEqual([])
    expect(uncoveredColumns(messages, table(btree('tenant_id', 'channel_id')), {}, scope)).toEqual([])
  })
})

describe('uncoveredColumns of a related() term', () => {
  const term = { field: messages.fields.channel_id!, related: { model: messages } }

  it('reads the relation as related, and pins it as in() does', () => {
    expect(uncoveredColumns(messages, table(btree('tenant_id'), btree('id')), {}, { tenantValue: 1, parents: [term] })[0]).toMatchObject({ field: 'channel_id', use: 'related' })
    expect(uncoveredColumns(messages, table(btree('tenant_id'), btree('channel_id', 'id')), { sort: [['id', 'asc']] }, { tenantValue: 1, parents: [term] })).toEqual([])
  })

  it('pins no relation a NOT related() term reads, which still needs an index', () => {
    const negated = { ...term, related: { model: messages, negated: true as const } }
    expect(uncoveredColumns(messages, table(btree('tenant_id'), btree('id')), {}, { tenantValue: 1, parents: [negated] })[0]).toMatchObject({ field: 'channel_id', use: 'related' })
    expect(uncoveredColumns(messages, table(btree('tenant_id'), btree('channel_id', 'id')), { sort: [['id', 'asc']] }, { tenantValue: 1, parents: [negated] })).toMatchObject([{ field: 'id', use: 'sort' }])
  })

  it('needs the key it selects served, under what the subfilter pins', () => {
    const selects = messages.fields.channel_id!
    expect(uncoveredColumns(messages, table(btree('tenant_id'), btree('id')), { selects })[0]).toMatchObject({ field: 'channel_id', use: 'related' })
    expect(uncoveredColumns(messages, table(btree('tenant_id'), btree('channel_id')), { selects })).toEqual([])
  })
})

describe('uncoveredColumns of a read that keeps the first rows per value', () => {
  const posts = resource('posts').table('posts')
    .fields({ id: f.integer(), channel_id: f.relation('channels'), created_at: f.timestamp(), tenant_id: f.integer() })
    .primaryKey((r) => r.id).tenant((r) => r.tenant_id).toModel()
  const sorted = { per: 'channel_id', sort: [['created_at', 'desc']] as Array<[string, 'asc' | 'desc']> }

  it('needs one index on the field with the sort under it, and names it', () => {
    expect(uncoveredColumns(posts, table(btree('tenant_id'), btree('channel_id'), btree('created_at')), sorted, { tenantValue: 1 })).toEqual([
      { field: 'channel_id', column: 'channel_id', use: 'per', need: 'btree', suggestion: 'create index on "posts" ("channel_id", "created_at")' },
    ])
    expect(uncoveredColumns(posts, table(btree('tenant_id'), btree('created_at', 'channel_id')), sorted, { tenantValue: 1 })[0]).toMatchObject({ use: 'per' })
  })

  it('takes it under the pinned tenant, and the field alone without a sort', () => {
    expect(uncoveredColumns(posts, table(btree('tenant_id'), btree('channel_id', 'created_at')), sorted, { tenantValue: 1 })).toEqual([])
    expect(uncoveredColumns(posts, table(btree('tenant_id', 'channel_id', 'created_at')), sorted, { tenantValue: 1 })).toEqual([])
    expect(uncoveredColumns(posts, table(btree('tenant_id'), btree('id')), { per: 'channel_id' }, { tenantValue: 1 })[0]).toMatchObject({ field: 'channel_id', use: 'per', suggestion: 'create index on "posts" ("channel_id")' })
    expect(uncoveredColumns(posts, table(btree('tenant_id'), btree('channel_id')), { per: 'channel_id' }, { tenantValue: 1 })).toEqual([])
  })

  it('suggests the index with the sort under it when the field is also filtered on', () => {
    const span = { start: 0, end: 0 }
    const filter: CheckedFilter = { kind: 'in', field: posts.fields.channel_id!, values: [{ kind: 'number', value: 1, raw: '1', span }], span }
    expect(uncoveredColumns(posts, table(btree('tenant_id'), btree('id')), { ...sorted, filter }, { tenantValue: 1 })).toEqual([
      { field: 'channel_id', column: 'channel_id', use: 'per', need: 'btree', suggestion: 'create index on "posts" ("channel_id", "created_at")' },
    ])
  })
})

describe('uncoveredColumns of a tenant', () => {
  const missing = { field: 'tenant_id', column: 'tenant_id', use: 'tenant', need: 'btree', suggestion: 'create index on "messages" ("tenant_id")' }

  it('needs an index leading with the tenant, whatever else the read names', () => {
    expect(uncoveredColumns(messages, table(btree('id')), {}, { tenantValue: 1 })).toEqual([missing])
    expect(uncoveredColumns(messages, table(btree('id'), btree('channel_id', 'tenant_id')), { sort: [['id', 'asc']] })).toEqual([missing])
  })

  it('still needs a leading tenant key when a filter pins the preceding key', () => {
    const span = { start: 0, end: 0 }
    const filter: CheckedFilter = { kind: 'in', field: messages.fields.channel_id!, values: [{ kind: 'number', value: 1, raw: '1', span }], span }
    expect(uncoveredColumns(messages, table(btree('channel_id', 'tenant_id')), { filter }, { tenantValue: 1 })).toEqual([missing])
  })

  it('takes one leading with it, but no partial one', () => {
    expect(uncoveredColumns(messages, table(btree('tenant_id', 'id')), {}, { tenantValue: 1 })).toEqual([])
    expect(uncoveredColumns(messages, table({ ...btree('tenant_id'), partial: true }), {}, { tenantValue: 1 })).toEqual([missing])
  })

  it('needs none for a read of every tenant', () => {
    expect(uncoveredColumns(messages, table(btree('id')), {}, { everyTenant: true })).toEqual([])
  })
})

describe('uncoveredColumns of a read beyond one tenant', () => {
  const sort = { sort: [['id', 'asc']] as [string, 'asc'][] }

  it('takes no index leading with the tenant, which a read of every tenant does not name', () => {
    expect(uncoveredColumns(messages, table(btree('tenant_id', 'id')), sort, { tenantValue: 1 })).toEqual([])
    expect(uncoveredColumns(messages, table(btree('tenant_id', 'id')), sort, { everyTenant: true })).toMatchObject([{ field: 'id', use: 'sort' }])
    expect(uncoveredColumns(messages, table(btree('id')), sort, { everyTenant: true })).toEqual([])
  })

  it('needs what each of its scopes needs', () => {
    const scopes: Scope = { anyOf: [{ tenantValue: 1 }, { everyTenant: true, parents: scope.parents }] }
    expect(uncoveredColumns(messages, table(btree('tenant_id'), btree('id')), sort, scopes)).toMatchObject([{ field: 'channel_id', use: 'parent' }])
    expect(uncoveredColumns(messages, table(btree('tenant_id'), btree('id'), btree('channel_id')), sort, scopes)).toEqual([])
    expect(uncoveredColumns(messages, table(btree('id'), btree('channel_id')), sort, scopes)).toMatchObject([{ field: 'tenant_id', use: 'tenant' }])
  })
})
