import { describe, expect, it } from 'vitest'
import type { ToolRecords } from '../assistant/records'
import { recordLoader } from './record-loader'
import { models } from './test-models'

type List = ToolRecords['list']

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
    const load = recordLoader({ list }, models)
    const found = await Promise.all([load('clients', 1), load('clients', 2), load('clients', 1), load('clients', '3')])
    expect(found.map((row) => row?.name)).toEqual(['Client 1', 'Client 2', 'Client 1', 'Client 3'])
    expect(asked).toEqual(['id = 1 OR id = 2 OR id = "3"'])
    expect(await load('clients', 2)).toEqual({ id: 2, name: 'Client 2' })
    expect(asked).toHaveLength(1)
  })

  it('gives nothing for an empty key or a record the list does not hold', async () => {
    const { asked, list } = clientsList()
    const load = recordLoader({ list }, models)
    expect(await Promise.all([load('clients', null), load('clients', ''), load('clients', 9)])).toEqual([undefined, undefined, undefined])
    expect(asked).toEqual(['id = 9'])
  })

  it('fails every read waiting on a list that fails', async () => {
    const failure = new Error('list failed')
    const load = recordLoader({ list: async () => Promise.reject(failure) }, models)
    await expect(Promise.all([load('clients', 1), load('clients', 2)])).rejects.toBe(failure)
  })
})
