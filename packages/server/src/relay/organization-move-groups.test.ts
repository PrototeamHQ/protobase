import { describe, expect, it } from 'vitest'
import { moveGroups } from './organization-move-groups'

const plain = (groups: ReturnType<typeof moveGroups>) => ({
  add: Object.fromEntries([...groups.add].map(([channel, users]) => [channel, [...users]])),
  remove: Object.fromEntries([...groups.remove].map(([channel, users]) => [channel, [...users]])),
})

describe('moveGroups', () => {
  it("puts members in their organization's channels and the rest out of them, each person once", () => {
    const current = new Map([['ann', ['acme']], ['bob', ['acme', 'globex']]])
    const rows = [
      { resource: 'channels', channel: '1', organization: 'acme' },
      { resource: 'channels', channel: '2', organization: 'acme' },
      { resource: 'rooms', channel: '9', organization: 'globex' },
    ]
    const pairs = [
      { organization: 'acme', user: 'ann' },
      { organization: 'acme', user: 'bob' },
      { organization: 'acme', user: 'ann' },
      { organization: 'globex', user: 'ann' },
      { organization: 'initech', user: 'bob' },
    ]
    expect(plain(moveGroups(current, rows, pairs))).toEqual({
      add: { 'people/acme': ['ann', 'bob'], 'channels/1': ['ann', 'bob'], 'channels/2': ['ann', 'bob'] },
      remove: { 'people/globex': ['ann'], 'rooms/9': ['ann'], 'people/initech': ['bob'] },
    })
  })

  it("takes a person who leaves out of the organization's people channel when it has no channel left that reaches it", () => {
    expect(plain(moveGroups(new Map(), [], [{ organization: 'acme', user: 'ann' }, { organization: 'acme', user: 'bob' }]))).toEqual({ add: {}, remove: { 'people/acme': ['ann', 'bob'] } })
    expect(plain(moveGroups(new Map([['ann', ['acme']]]), [], [{ organization: 'acme', user: 'ann' }]))).toEqual({ add: {}, remove: {} })
  })

  it('groups 10,000 members joining 10 channels and its people channel at once in linear time', () => {
    const users = Array.from({ length: 10_000 }, (_, index) => `user-${index}`)
    const current = new Map(users.map((user) => [user, ['acme']]))
    const rows = Array.from({ length: 10 }, (_, index) => ({ resource: 'channels', channel: String(index), organization: 'acme' }))
    const started = performance.now()
    const groups = moveGroups(current, rows, users.map((user) => ({ organization: 'acme', user })))
    expect(performance.now() - started).toBeLessThan(500)
    expect([...groups.add.values()].map((members) => members.size)).toEqual(Array(11).fill(10_000))
  })
})
