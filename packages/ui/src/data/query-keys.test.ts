import { QueryClient } from '@tanstack/react-query'
import type { Client } from '@protobase/client'
import { describe, expect, it } from 'vitest'
import { listPagesQuery, type UseListParams } from './use-list'
import { batchesPart, invalidateResource, isLiveList, keys, readsResource } from './query-keys'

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

describe('a page whose batches read another resource', () => {
  it('is read again when that resource changes', () => {
    const key = ['first-page', 'tasks', '', 'id asc', 'title', batchesPart([{ resource: 'claims' }])]
    expect(readsResource(key, new Set(['claims']))).toBe(true)
    expect(readsResource(key, new Set(['notes']))).toBe(false)
  })

  it('counts the resources a list reads through related() terms of its filter, nested ones too', () => {
    const key = keys.navRecent('calls', 'related(id, participants.call_id, (user_id = @user.id AND related(team_id, teams.id, (open = true)))) AND state != "done"', '', 10, [])
    expect(['calls', 'participants', 'teams', 'notes'].map((resource) => readsResource(key, new Set([resource])))).toEqual([true, true, true, false])
    expect(readsResource(keys.facets('calls', 'state', 'NOT related(id, participants.call_id)'), new Set(['participants']))).toBe(true)
  })
})


describe('invalidateResource', () => {
  it('refreshes charts, facets, labels and indirect reads without discarding the saved record or unrelated lists', async () => {
    const cache = new QueryClient()
    const affected = [
      keys.series('participants', 'created_at', '', 'day', ''),
      keys.histogram('participants', 'age', 10, ''),
      keys.labels('participants', ['1']),
      keys.facets('calls', 'participant_id', '', 'participants'),
      keys.facets('calls', 'state', 'related(id, participants.call_id)'),
      ['plan', 'calls', ['calls', 'participants'], {}],
      ['first-page', 'calls', batchesPart([{ resource: 'participants' }])],
    ]
    const record = keys.record('participants', '1')
    const unrelated = keys.navRecent('notes', '', '', 10, [])
    for (const key of [...affected, record, unrelated]) cache.setQueryData(key, [])
    await invalidateResource(cache, ['participants'])
    expect(cache.getQueryCache().findAll({ stale: true }).map((query) => query.queryKey)).toEqual(affected)
    await invalidateResource(cache, ['calls', 'participants'], { includeRecord: true })
    expect(cache.getQueryState(record)?.isInvalidated).toBe(true)
    expect(cache.getQueryState(unrelated)?.isInvalidated).toBe(false)
  })
})
