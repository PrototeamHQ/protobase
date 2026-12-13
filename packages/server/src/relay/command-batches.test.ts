import { describe, expect, it } from 'vitest'
import { commandBatches, sendJobBytes } from './command-batches'
import type { RelayCommand } from './relay-commands'

const publish = (id: string, users: string[]): RelayCommand => ({ kind: 'publish', id, channel: 'people', users, event: 'presence_changed', payload: { user: 'ann' } })

// A publish whose request body is `bytes` bytes as JSON.
const publishOf = (id: string, bytes: number) => {
  const empty = Buffer.byteLength(JSON.stringify({ id, channel: 'people', users: [''], event: 'presence_changed', payload: { user: 'ann' } }))
  return publish(id, ['x'.repeat(bytes - empty)])
}

describe('commandBatches', () => {
  it('keeps the commands in order in one job while they fit', () => {
    const commands = [publish('1', ['ann']), { kind: 'add' as const, channel: 'c/1', users: ['bob'] }, publish('2', ['bob'])]
    expect(commandBatches(commands, 65536)).toEqual({ batches: [commands], dropped: [] })
  })

  it('takes a command of exactly the request limit and drops one byte more, wherever it is', () => {
    const fits = publishOf('1', 1000)
    const over = publishOf('2', 1001)
    const after = publish('3', ['ann'])
    expect(commandBatches([fits, over, after], 1000)).toEqual({ batches: [[fits, after]], dropped: [{ command: over, bytes: 1001 }] })
  })

  it('splits a join or leave over the request limit into parts in its place, each body within it', () => {
    const before = publish('1', ['ann'])
    const remove = { kind: 'remove' as const, channel: 'c/1', users: Array.from({ length: 5000 }, (_, n) => `user-${n}`) }
    const after = publish('2', ['bob'])
    const { batches, dropped } = commandBatches([before, remove, after], 1000)
    const commands = batches.flat()
    expect(dropped).toEqual([])
    expect(commands[0]).toEqual(before)
    expect(commands.at(-1)).toEqual(after)
    const parts = commands.slice(1, -1)
    expect(parts.length).toBeGreaterThan(1)
    expect(parts.every((part) => part.kind === 'remove' && part.channel === 'c/1')).toBe(true)
    expect(parts.flatMap((part) => (part.kind === 'remove' ? part.users : []))).toEqual(remove.users)
    for (const part of parts) expect(Buffer.byteLength(JSON.stringify({ channel: 'c/1', users: part.kind === 'remove' ? part.users : [] }))).toBeLessThanOrEqual(1000)
  })

  it("keeps a whole organization's leave within jobs the queue takes, which one command of it would not fit", () => {
    const remove = { kind: 'remove' as const, channel: 'channels/1', users: Array.from({ length: 40_000 }, (_, n) => String(n).padStart(32, '0')) }
    const { batches, dropped } = commandBatches([remove], 65536)
    expect(dropped).toEqual([])
    expect(batches.length).toBeGreaterThan(1)
    for (const batch of batches) expect(Buffer.byteLength(JSON.stringify(batch))).toBeLessThanOrEqual(sendJobBytes + 1024)
    expect(batches.flat().flatMap((part) => (part.kind === 'remove' ? part.users : []))).toEqual(remove.users)
  })

  it('drops a join or leave of someone whose body alone is over the request limit, which the relay refuses on every try', () => {
    const add = { kind: 'add' as const, channel: 'c/1', users: ['x'.repeat(100)] }
    expect(commandBatches([add], 50)).toEqual({ batches: [], dropped: [{ command: add, bytes: Buffer.byteLength(JSON.stringify({ channel: 'c/1', users: add.users })) }] })
  })

  it('starts a new job where the next command would take the job over its size, keeping their order', () => {
    const big = Array.from({ length: 5 }, (_, n) => publishOf(String(n), 200 * 1024))
    const { batches, dropped } = commandBatches(big, 256 * 1024)
    expect(dropped).toEqual([])
    expect(batches).toEqual([[big[0], big[1]], [big[2], big[3]], [big[4]]])
    for (const batch of batches) expect(batch.reduce((sum, command) => sum + Buffer.byteLength(JSON.stringify(command)), 0)).toBeLessThanOrEqual(sendJobBytes)
  })

  it('queues nothing for no commands', () => {
    expect(commandBatches([], 65536)).toEqual({ batches: [], dropped: [] })
  })
})
