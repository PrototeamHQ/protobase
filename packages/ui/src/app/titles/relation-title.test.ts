import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import type { Client } from '@protobase/client'
import type { ResourceModel, ViewModel } from '@protobase/schema'
import { recordTitleOf } from './record-title-of'
import { relationTitle, relationTitleQuery } from './relation-title'

const target = { name: 'direct_messages', primaryKey: ['id'], fields: { id: { name: 'id', type: 'text' }, topic: { name: 'topic', type: 'text' }, member_ids_names: { name: 'member_ids_names', type: 'text' } } } as unknown as ResourceModel
const stored = { resource: 'direct_messages', title: 'topic', fields: {}, filters: [], layout: [], actions: [] } as unknown as ViewModel
// Titled by the reader field the server works out for each reader
const derived = { ...stored, titleFrom: { reader: 'member_ids_names', fields: ['member_ids_names'] } } as ViewModel
const row = { id: 'dm-1', topic: 'Launch', member_ids_names: 'Sam Okafor' }
const titleOf = recordTitleOf

const clientWith = (items: Record<string, unknown>[]) => ({ list: vi.fn(async () => ({ items, nextPageToken: '' })) }) as unknown as Client & { list: ReturnType<typeof vi.fn> }

describe('relationTitleQuery', () => {
  it('caches a stored title only once', async () => {
    const cache = new QueryClient()
    const query = relationTitleQuery(clientWith([row]), target, stored, row.id)
    await cache.fetchQuery(query)
    expect(cache.getQueryCache().getAll().map((entry) => entry.queryKey)).toEqual([query.queryKey])
  })

  it('reads the label field of a stored title', async () => {
    const client = clientWith([row])
    const query = relationTitleQuery(client, target, stored, 'dm-1')
    const data = await query.queryFn()
    expect(data).toEqual([['dm-1', 'Launch']])
    expect(relationTitle(data, titleOf, target, stored, row.id)).toBe('Launch')
    expect(client.list).toHaveBeenCalledWith('direct_messages', expect.objectContaining({ fields: ['id', 'topic'] }))
  })

  it('reads the fields a derived title reads, which relationTitle titles for the reader', async () => {
    const client = clientWith([row])
    const query = relationTitleQuery(client, target, derived, 'dm-1')
    const data = await query.queryFn()
    expect(client.list).toHaveBeenCalledWith('direct_messages', expect.objectContaining({ fields: ['id', 'member_ids_names'], pageSize: 1 }))
    expect(relationTitle(data, titleOf, target, derived, 'dm-1')).toBe('Sam Okafor')
  })

  it('names a record not found by its key, and nothing while it loads', async () => {
    const data = await relationTitleQuery(clientWith([]), target, derived, 'dm-9').queryFn()
    expect(relationTitle(data, titleOf, target, derived, 'dm-9')).toBe('dm-9')
    expect(relationTitle(undefined, titleOf, target, derived, 'dm-9')).toBeUndefined()
  })
})
