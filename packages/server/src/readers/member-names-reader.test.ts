import { describe, expect, it } from 'vitest'
import type { ReaderContext } from '@protobase/schema'
import { memberNamesReader } from './member-names-reader'

const names: Record<string, string> = { 'u-maya': 'Maya Jansen', 'u-sam': 'Sam Okafor', 'u-lin': 'Lin Park' }

const contextFor = (id: string, asked: string[][] = []): ReaderContext => ({
  caller: { id, roles: [] },
  db: undefined as never,
  memberNames: async (ids) => {
    asked.push([...ids])
    return Object.fromEntries(ids.flatMap((user) => (names[user] ? [[user, names[user]]] : [])))
  },
})

describe('the members reader field', () => {
  it('names each record after the people other than the reader, in the order they were added, from one read of the page', async () => {
    const asked: string[][] = []
    const rows = [{ member_ids: ['u-maya', 'u-sam', 'u-lin'] }, { member_ids: ['u-sam', 'u-maya'] }]
    expect(await memberNamesReader('member_ids').compute(rows, contextFor('u-maya', asked))).toEqual(['Sam Okafor, Lin Park', 'Sam Okafor'])
    expect(asked).toEqual([['u-sam', 'u-lin']])
    expect(await memberNamesReader('member_ids').compute(rows, contextFor('u-sam'))).toEqual(['Maya Jansen, Lin Park', 'Maya Jansen'])
  })

  it('is empty while a person is no member or has no name, and for a field without other people', async () => {
    const rows = [{ member_ids: ['u-maya', 'u-gone'] }, { member_ids: ['u-maya'] }, { member_ids: null }]
    expect(await memberNamesReader('member_ids').compute(rows, contextFor('u-maya'))).toEqual([undefined, undefined, undefined])
  })
})
