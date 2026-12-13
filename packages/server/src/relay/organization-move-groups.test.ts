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
    const departed = [
      { resource: 'rooms', channel: '9', user: 'ann' },
      { resource: 'rooms', channel: '8', user: 'ann' },
      { resource: 'rooms', channel: '9', user: 'carl' },
    ]
    expect(plain(moveGroups(reached, joined, departed))).toEqual({
      add: { 'channels/1': ['ann', 'bob'], 'channels/2': ['ann', 'bob'] },
      remove: { 'rooms/9': ['ann', 'carl'], 'rooms/8': ['ann'] },
    })
  })

  it('groups 10,000 members joining 10 channels at once in linear time', () => {
    const users = Array.from({ length: 10_000 }, (_, index) => `user-${index}`)
    const reached = Array.from({ length: 10 }, (_, index) => ({ resource: 'channels', channel: String(index), organization: 'acme' }))
    const started = performance.now()
    const groups = moveGroups(reached, users.map((user) => ({ organization: 'acme', user })), [])
    expect(performance.now() - started).toBeLessThan(500)
    expect([...groups.add.values()].map((members) => members.size)).toEqual(Array(10).fill(10_000))
  })
})
