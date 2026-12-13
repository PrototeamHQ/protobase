import { describe, expect, it } from 'vitest'
import { moveGroups } from './organization-move-groups'

const plain = (groups: ReturnType<typeof moveGroups>) => ({
  add: Object.fromEntries([...groups.add].map(([channel, users]) => [channel, [...users]])),
  remove: Object.fromEntries([...groups.remove].map(([channel, users]) => [channel, [...users]])),
})

describe('moveGroups', () => {
  it("puts people who joined in their organization's channels and those who left out of the channels read for them, each person once", () => {
    const reached = [
      { resource: 'channels', channel: '1', organization: 'acme' },
      { resource: 'channels', channel: '2', organization: 'acme' },
      { resource: 'rooms', channel: '9', organization: 'globex' },
    ]
    const joined = [
      { organization: 'acme', user: 'ann' },
      { organization: 'acme', user: 'bob' },
      { organization: 'acme', user: 'ann' },
    ]
    const left = [
      { organization: 'globex', user: 'ann' },
      { organization: 'initech', user: 'bob' },
    ]
    const departed = [
      { resource: 'rooms', channel: '9', user: 'ann' },
      { resource: 'rooms', channel: '8', user: 'ann' },
      { resource: 'rooms', channel: '9', user: 'carl' },
    ]
    expect(plain(moveGroups(reached, joined, left, departed))).toEqual({
      add: { 'people/acme': ['ann', 'bob'], 'channels/1': ['ann', 'bob'], 'channels/2': ['ann', 'bob'] },
      remove: { 'people/globex': ['ann'], 'people/initech': ['bob'], 'rooms/9': ['ann', 'carl'], 'rooms/8': ['ann'] },
    })
  })

  it("takes a person who leaves out of the organization's people channel when it has no channel left that reaches it", () => {
    expect(plain(moveGroups([], [], [{ organization: 'acme', user: 'ann' }, { organization: 'acme', user: 'bob' }], []))).toEqual({ add: {}, remove: { 'people/acme': ['ann', 'bob'] } })
    expect(plain(moveGroups([], [{ organization: 'acme', user: 'ann' }], [], []))).toEqual({ add: {}, remove: {} })
  })

  it('groups 10,000 members joining 10 channels and its people channel at once in linear time', () => {
    const users = Array.from({ length: 10_000 }, (_, index) => `user-${index}`)
    const reached = Array.from({ length: 10 }, (_, index) => ({ resource: 'channels', channel: String(index), organization: 'acme' }))
    const started = performance.now()
    const groups = moveGroups(reached, users.map((user) => ({ organization: 'acme', user })), [], [])
    expect(performance.now() - started).toBeLessThan(500)
    expect([...groups.add.values()].map((members) => members.size)).toEqual(Array(11).fill(10_000))
  })
})
