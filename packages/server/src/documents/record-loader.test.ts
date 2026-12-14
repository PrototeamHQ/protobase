import { describe, expect, it } from 'vitest'
import type { ToolRecords } from '../assistant/records'
import { forbidden, HttpProblem, notFound } from '../problem'
import { recordLoader } from './record-loader'
import { models } from './test-models'

type List = ToolRecords['list']

const get: ToolRecords['get'] = async () => Promise.reject(new Error('not read on its own'))

// A list of clients 1 to 3 that writes down every filter it was asked
const clientsList = () => {
  const asked: string[] = []
  const list: List = async (_resource, params = {}) => {
    asked.push(String(params.filter))
    const keys = [...String(params.filter).matchAll(/id = "?(\d+)/g)].map(([, id]) => Number(id)).filter((id) => id <= 3)
    return { items: keys.map((id) => ({ id, name: `Client ${id}` })), next_page_token: '' } as never
  }
  return { asked, list }
}

describe('recordLoader', () => {
  it('reads the keys asked for together in one list, once each', async () => {
    const { asked, list } = clientsList()
    const load = recordLoader({ list, get }, models)
    const found = await Promise.all([load('clients', 1), load('clients', 2), load('clients', 1), load('clients', '3')])
    expect(found.map((row) => row?.name)).toEqual(['Client 1', 'Client 2', 'Client 1', 'Client 3'])
    expect(asked).toEqual(['id = 1 OR id = 2 OR id = "3"'])
    expect(await load('clients', 2)).toEqual({ id: 2, name: 'Client 2' })
    expect(asked).toHaveLength(1)
  })

  it('gives nothing for an empty key or a record the list does not hold', async () => {
    const { asked, list } = clientsList()
    const load = recordLoader({ list, get }, models)
    expect(await Promise.all([load('clients', null), load('clients', ''), load('clients', 9)])).toEqual([undefined, undefined, undefined])
    expect(asked).toEqual(['id = 9'])
  })

  it('fails every read waiting on a list that fails', async () => {
    const failure = new Error('list failed')
    const load = recordLoader({ list: async () => Promise.reject(failure), get }, models)
    await expect(Promise.all([load('clients', 1), load('clients', 2)])).rejects.toBe(failure)
  })

  it('reads each record by its key for a caller who may not list them, and gives nothing for one they may not read', async () => {
    const list: List = async () => Promise.reject(forbidden('access-denied', 'You may not list clients'))
    const one: ToolRecords['get'] = async (_resource, key) => (key === 1 ? { record: { id: 1, name: 'Ada' }, etag: '' } : Promise.reject(notFound('No clients with this key')))
    const load = recordLoader({ list, get: one }, models)
    expect(await Promise.all([load('clients', 1), load('clients', 2)])).toEqual([{ id: 1, name: 'Ada' }, undefined])
  })

  it('gives nothing of a resource the caller has no access to, and fails on any other failure of a read by key', async () => {
    const list: List = async () => Promise.reject(notFound('There is no resource "clients"'))
    const none = recordLoader({ list, get: async () => Promise.reject(notFound('There is no resource "clients"')) }, models)
    expect(await none('clients', 1)).toBeUndefined()
    const busy = new HttpProblem(503, 'busy', 'Service Unavailable', 'Try again')
    await expect(recordLoader({ list, get: async () => Promise.reject(busy) }, models)('clients', 1)).rejects.toBe(busy)
  })
})
