import { expect, it, vi } from 'vitest'
import { batchPeople } from './batch-people'

it('batches distinct rows of a page and returns only each lookup’s ids', async () => {
  const read = vi.fn(async (_client: object, ids: string[]) => ids.filter((id) => id !== 'gone').map((id) => ({ id })))
  const batch = batchPeople(read, ({ id }) => id)
  const client = {}
  const first = Array.from({ length: 100 }, (_, at) => `u${at}`)
  const [a, b] = await Promise.all([batch(client, 'me', first), batch(client, 'me', ['u5', 'last', 'gone'])])
  expect(a).toEqual(first.map((id) => ({ id })))
  expect(b).toEqual([{ id: 'u5' }, { id: 'last' }])
  expect(read.mock.calls).toEqual([[client, first], [client, ['last', 'gone']]])
})

it('does not batch requests for different viewers', async () => {
  const read = vi.fn(async (_client: object, ids: string[]) => ids)
  const batch = batchPeople(read, (id) => id)
  const client = {}
  await Promise.all([batch(client, 'alice', ['1']), batch(client, 'bob', ['2'])])
  expect(read.mock.calls).toEqual([[client, ['1']], [client, ['2']]])
})
