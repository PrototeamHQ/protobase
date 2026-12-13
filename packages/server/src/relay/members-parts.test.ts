import { describe, expect, it } from 'vitest'
import { membersParts } from './members-parts'

const bodyBytes = (channel: string, users: string[]) => Buffer.byteLength(JSON.stringify({ channel, users }))

describe('membersParts', () => {
  it('keeps a command whose body fits as it is', () => {
    const add = { kind: 'add' as const, channel: 'c/1', users: ['ann', 'bob'] }
    expect(membersParts(add, bodyBytes('c/1', ['ann', 'bob']))).toEqual([add])
  })

  it('splits its people in order into parts, each body within the limit with its channel and envelope', () => {
    const users = Array.from({ length: 1000 }, (_, n) => `user-${'é'.repeat(n % 5)}${n}`)
    const parts = membersParts({ kind: 'remove', channel: 'channels/7', users }, 4096)!
    expect(parts.length).toBeGreaterThan(1)
    expect(parts.flatMap((part) => part.users)).toEqual(users)
    for (const part of parts) expect(bodyBytes('channels/7', part.users)).toBeLessThanOrEqual(4096)
    expect(bodyBytes('channels/7', [...parts[0]!.users, parts[1]!.users[0]!])).toBeGreaterThan(4096)
  })

  it('answers nothing when one person alone does not fit', () => {
    expect(membersParts({ kind: 'add', channel: 'c/1', users: ['ann', 'x'.repeat(100)] }, 64)).toBeUndefined()
  })
})
