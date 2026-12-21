import type { Client } from '@protobase/client'
import { describe, expect, it } from 'vitest'
import { listPagesQuery, type UseListParams } from './use-list'
import { batchesQueryKey, isLiveList, keys, readsResource } from './query-keys'

const keyOf = (request: UseListParams) => listPagesQuery({} as Client, 'messages', request).queryKey

describe('isLiveList', () => {
  it('is a list that follows its own query, with or without labels and an interval', () => {
    expect(isLiveList(keyOf({ fields: ['id'], live: true }))).toBe(true)
    expect(isLiveList(keyOf({ fields: ['id'], labels: { sender_id: 'name' }, live: { every: 1000 } }))).toBe(true)
  })

  it('is no plain list, not one whose fields or labels hold live, and no other list query', () => {
    expect(isLiveList(keyOf({ fields: ['id'] }))).toBe(false)
    expect(isLiveList(keyOf({ fields: ['live'], labels: {} }))).toBe(false)
    expect(isLiveList(keyOf({ fields: ['live'], labels: { live: 'name' } }))).toBe(false)
    expect(isLiveList(keys.navRecent('messages', '', '', 50, ['id']))).toBe(false)
  })
})

describe('readsResource', () => {
  it("counts the lists and counts batched in a list's records as reads of what they read, not only of the rows'", () => {
    const key = batchesQueryKey('tasks', ['claims'], '[]', ['1', '2'])
    expect(readsResource(key, new Set(['claims']))).toBe(true)
    expect(readsResource(key, new Set(['tasks']))).toBe(true)
    expect(readsResource(key, new Set(['invoices']))).toBe(false)
  })
})
