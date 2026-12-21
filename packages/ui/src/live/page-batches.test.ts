import { describe, expect, it } from 'vitest'
import type { Client } from '@protobase/client'
import type { PageBatch } from '@protobase/layout'
import { f, resource } from '@protobase/schema'
import { loadBatchesByPage, loadPageBatches } from './page-batches'

const claims = resource('claims').table('claims').fields({ id: f.integer(), task_id: f.integer().filterable(), who: f.text() }).primaryKey((r) => r.id).toModel()
const resources = { claims }

const many: PageBatch = { kind: 'many', block: '/children/1', resource: 'claims', by: 'task_id', source: 'id', orderBy: 'id desc', perPage: 2, fields: ['id', 'task_id', 'who'] }
const count: PageBatch = { kind: 'count', block: '/children/2', resource: 'claims', by: 'task_id', source: 'id', filter: 'who = "ann"' }

// A client that answers every list with claims for the tasks it asks for, and counts per task, recording each request
const recording = () => {
  const requests: Array<{ method: string; params: Record<string, unknown> }> = []
  const client = {
    list: async (_: string, params: Record<string, unknown>) => {
      requests.push({ method: 'list', params })
      const tasks = [...String(params.filter).matchAll(/\d+/g)].map((match) => Number(match[0]))
      return { items: tasks.flatMap((task) => [{ id: task * 10, task_id: task, who: 'ann' }, { id: task * 10 + 1, task_id: task, who: 'bo' }]), nextPageToken: '' }
    },
    aggregate: async (_: string, params: Record<string, unknown>) => {
      requests.push({ method: 'aggregate', params })
      return { groups: [{ value: 1, count: 3 }] }
    },
  } as unknown as Client
  return { client, requests }
}

describe('loadPageBatches', () => {
  it("reads each list and count once for a page of 40 cards, and gives each card its own rows and count", async () => {
    const { client, requests } = recording()
    const records = Array.from({ length: 40 }, (_, index) => ({ id: index + 1 }))
    const batched = await loadPageBatches({ client, resources, views: {}, batches: [many, count], records })
    expect(requests.map((request) => request.method)).toEqual(['list', 'aggregate'])
    expect(requests[0]!.params).toMatchObject({ orderBy: 'id desc', pageSize: 80, limitPer: { field: 'task_id', count: 2 }, fields: ['id', 'task_id', 'who'] })
    expect(String(requests[0]!.params.filter)).toMatch(/^in\(task_id, 1, 2, .*, 40\)$/)
    expect(requests[1]!.params).toMatchObject({ groupBy: 'task_id', filter: '(in(task_id, 1, 2, ' + Array.from({ length: 38 }, (_, index) => index + 3).join(', ') + ')) AND (who = "ann")', limit: 40 })
    expect(batched[0]).toEqual({ '/children/1': { rows: [{ id: 10, task_id: 1, who: 'ann' }, { id: 11, task_id: 1, who: 'bo' }], labels: {} }, '/children/2': { total: 3 } })
    expect(batched[1]!['/children/2']).toEqual({ total: 0 })
  })

  it('reads nothing for records that hold no value to read by', async () => {
    const { client, requests } = recording()
    expect(await loadPageBatches({ client, resources, views: {}, batches: [many], records: [{ id: null }] })).toEqual([{ '/children/1': { rows: [] } }])
    expect(requests).toEqual([])
  })

  it('splits a list whose records per value would pass the largest page into reads that each fit it', async () => {
    const { client, requests } = recording()
    const records = Array.from({ length: 30 }, (_, index) => ({ id: index + 1 }))
    await loadPageBatches({ client, resources, views: {}, batches: [{ ...many, perPage: 25 }], records })
    expect(requests.map((request) => request.params.pageSize)).toEqual([500, 250])
  })

  it('reads records that came together a page at a time', async () => {
    const { client, requests } = recording()
    const records = Array.from({ length: 90 }, (_, index) => ({ id: index + 1 }))
    expect(await loadBatchesByPage({ client, resources, views: {}, batches: [count], records })).toHaveLength(90)
    expect(requests.map((request) => request.params.limit)).toEqual([40, 40, 10])
  })
})

describe('a batch that fails', () => {
  it('fails its own block alone, and the page and its other batches still read', async () => {
    const refused = new Error('You may not count claims')
    const { client } = recording()
    const failing = { ...client, aggregate: async () => Promise.reject(refused) } as unknown as Client
    const [first] = await loadPageBatches({ client: failing, resources, views: {}, batches: [many, count], records: [{ id: 1 }] })
    expect(first!['/children/2']).toEqual({ error: refused })
    expect(first!['/children/1']).toEqual({ rows: [{ id: 10, task_id: 1, who: 'ann' }, { id: 11, task_id: 1, who: 'bo' }], labels: {} })
  })
})

