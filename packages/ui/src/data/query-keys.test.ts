import type { Client } from '@protobase/client'
import { describe, expect, it } from 'vitest'
import { listPagesQuery, type UseListParams } from './use-list'
import { isLiveList, keys } from './query-keys'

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
