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

  it('keeps a join or leave over the request limit, which the client sends in parts', () => {
    const add = { kind: 'add' as const, channel: 'c/1', users: Array.from({ length: 5000 }, (_, n) => `user-${n}`) }
    expect(commandBatches([add], 1000)).toEqual({ batches: [[add]], dropped: [] })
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
