import { describe, expect, it, vi } from 'vitest'
import { RelayRefusal, type RelayClient } from './relay-commands'
import { idleRelayJobs, relayJobs } from './relay-jobs'

const fakeClient = (send: RelayClient['send'] = async () => 1) => ({ send: vi.fn(send), closeSession: vi.fn(async () => 1) })
const db = {} as never
const context = { db } as never
const requestBytes = 65536
const peopleAccess = {
  eligible: async (users: readonly string[]) => [...users],
  moves: async () => undefined,
  presence: async () => [],
}

describe('relayJobs', () => {
  it('sends every command, passing over and reporting a join or notice the relay refuses', async () => {
    const refusal = new RelayRefusal(400, 'refused')
    const client = fakeClient(async (command) => {
      if (command.kind === 'add') throw refusal
      return 1
    })
    const report = vi.fn()
    const [send] = relayJobs({ settle: async () => {}, departures: async () => [], client, sessionEnd: async () => undefined, moves: async () => [], report, requestBytes }).jobs
    await send!.options.run({ commands: [{ kind: 'add', channel: 'c/1', users: ['u1'] }, { kind: 'remove', channel: 'c/1', users: ['u1'] }] } as never, context)
    expect(client.send).toHaveBeenCalledTimes(2)
    expect(report).toHaveBeenCalledWith(refusal)
  })

  it('reports a removal the relay refuses and fails the send, holding back the commands after it until the relay takes it', async () => {
    const refusal = new RelayRefusal(413, 'too large')
    const client = fakeClient(async (command) => {
      if (command.kind === 'remove') throw refusal
      return 1
    })
    const report = vi.fn()
    const [send] = relayJobs({ settle: async () => {}, departures: async () => [], client, sessionEnd: async () => undefined, moves: async () => [], report, requestBytes }).jobs
    const notice = { kind: 'publish' as const, id: 'n1', channel: 'c/1', event: 'change', payload: {} }
    await expect(send!.options.run({ commands: [{ kind: 'remove', channel: 'c/1', users: ['u1'] }, notice] } as never, context)).rejects.toBe(refusal)
    expect(client.send).toHaveBeenCalledTimes(1)
    expect(report).toHaveBeenCalledWith(refusal)
  })

  it('fails the send on any other error, so the job tries again', async () => {
    const client = fakeClient(async () => {
      throw new Error('down')
    })
    const [send] = relayJobs({ settle: async () => {}, departures: async () => [], client, sessionEnd: async () => undefined, moves: async () => [], report: vi.fn(), requestBytes }).jobs
    await expect(send!.options.run({ commands: [{ kind: 'add', channel: 'c/1', users: ['u1'] }] } as never, context)).rejects.toThrow('down')
  })

  it("closes each deleted session's sockets", async () => {
    const client = fakeClient()
    const [, closeSessions] = relayJobs({ settle: async () => {}, departures: async () => [], client, sessionEnd: async () => undefined, moves: async () => [], report: vi.fn(), requestBytes }).jobs
    await closeSessions!.options.run({ sessions: ['s1', 's2'] } as never, context)
    expect(client.closeSession.mock.calls).toEqual([['s1'], ['s2']])
  })

  it("closes an expired or gone session's sockets at its expiry", async () => {
    const client = fakeClient()
    const [, , expiry] = relayJobs({ settle: async () => {}, departures: async () => [], client, sessionEnd: async () => new Date(Date.now() - 1000), moves: async () => [], report: vi.fn(), requestBytes }).jobs
    await expiry!.options.run({ session: 's1' } as never, context)
    expect(client.closeSession).toHaveBeenCalledWith('s1')
  })

  it('waits for the new expiry of a session that was extended', async () => {
    const client = fakeClient()
    const later = new Date(Date.now() + 60_000)
    const [, , expiry] = relayJobs({ settle: async () => {}, departures: async () => [], client, sessionEnd: async () => later, moves: async () => [], report: vi.fn(), requestBytes }).jobs
    const enqueue = vi.spyOn(expiry!, 'enqueue').mockResolvedValue(undefined as never)
    await expiry!.options.run({ session: 's1' } as never, context)
    expect(client.closeSession).not.toHaveBeenCalled()
    expect(enqueue).toHaveBeenCalledWith(db, { session: 's1' }, { key: 's1', runAt: later })
  })

  it("sends the moves of an organization's members the member table's trigger queued, read as membership stands when it runs, then settles the departures read before them", async () => {
    const remove = { kind: 'remove' as const, channel: 'channels/1', users: ['bob'] }
    const read = [{ organization: 'o1', user: 'bob', generation: '7' }]
    const departures = vi.fn(async () => read)
    const moves = vi.fn(async () => [remove])
    const client = fakeClient()
    const settle = vi.fn(async () => {})
    const [send] = relayJobs({ settle, departures, client, sessionEnd: async () => undefined, moves, report: vi.fn(), requestBytes }).jobs
    await send!.options.run({ members: [{ organization: 'o1', user: 'bob' }] } as never, { db, job: { id: 'job-2' } } as never)
    expect(departures).toHaveBeenCalledWith(db, [{ organization: 'o1', user: 'bob' }])
    expect(departures.mock.invocationCallOrder[0]).toBeLessThan(moves.mock.invocationCallOrder[0]!)
    expect(moves).toHaveBeenCalledWith(db, [{ organization: 'o1', user: 'bob' }], 'job-2')
    expect(client.send).toHaveBeenCalledWith(remove)
    expect(settle).toHaveBeenCalledWith(db, read)
  })

  it('leaves the departures of a move unsettled while the relay refuses its removal, so dispatches still take those people out', async () => {
    const remove = { kind: 'remove' as const, channel: 'channels/1', users: ['bob'] }
    const client = fakeClient(async () => {
      throw new RelayRefusal(413, 'too large')
    })
    const settle = vi.fn(async () => {})
    const [send] = relayJobs({ settle, departures: async () => [], client, sessionEnd: async () => undefined, moves: async () => [remove], report: vi.fn(), requestBytes }).jobs
    await expect(send!.options.run({ members: [{ organization: 'o1', user: 'bob' }] } as never, { db, job: { id: 'job-3' } } as never)).rejects.toThrow('too large')
    expect(settle).not.toHaveBeenCalled()
  })

  it('updates the people channels without closing a session and schedules one ordered recheck after old tickets expire', async () => {
    const client = fakeClient()
    const remove = { kind: 'remove' as const, channel: 'rooms/1', users: ['u1'] }
    const moves = vi.fn(async () => ({
      removed: ['u1'], channel: 'people/app', observed: [],
      commands: (async function* () { yield [remove] })(),
    }))
    const jobDb = { transaction: () => ({ execute: (work: (trx: typeof db) => Promise<void>) => work(db) }) }
    const jobs = relayJobs({
      client, report: vi.fn(), requestBytes,
      sessionEnd: async () => undefined, moves: async () => [], departures: async () => [], settle: async () => {},
      people: { ...peopleAccess, moves },
    })
    const [send, , , recheck] = jobs.jobs
    expect(jobs.jobs.map(({ name }) => name)).toEqual(['relay.people-send', 'relay.close-sessions', 'relay.session-expiry', 'relay.people-recheck'])
    const enqueue = vi.spyOn(recheck!, 'enqueue').mockResolvedValue(undefined as never)
    const queue = vi.spyOn(send!, 'enqueue').mockResolvedValue(undefined as never)
    const peopleSends = vi.spyOn(send!, 'enqueueMany').mockResolvedValue([])
    const job = { db: jobDb, job: { id: 'moved' } } as never
    const started = Date.now()
    await send!.options.run({ people: ['u1'] } as never, job)
    expect(moves).toHaveBeenCalledWith(jobDb, ['u1'], 'moved')
    expect(client.send).toHaveBeenCalledExactlyOnceWith(remove)
    expect(client.closeSession).not.toHaveBeenCalled()
    expect(enqueue).toHaveBeenCalledExactlyOnceWith(db, { people: ['u1'] }, { key: 'moved', runAt: expect.any(Date) })
    const first = enqueue.mock.calls[0]?.[2]?.runAt
    expect(first?.getTime()).toBeGreaterThanOrEqual(started + 61_000)
    await recheck!.options.run({ people: ['u1'] } as never, context)
    expect(queue).toHaveBeenCalledExactlyOnceWith(db, { people: ['u1'], recheck: true }, { group: 'relay' })
    await send!.options.run({ people: ['u1'], recheck: true } as never, job)
    expect(client.send.mock.calls).toEqual([[remove], [remove]])
    expect(enqueue).toHaveBeenCalledOnce()
    await jobs.queue(db, [remove])
    expect(peopleSends).toHaveBeenLastCalledWith(db, [{ payload: { commands: [remove] }, options: { group: 'relay' } }])
  })

  it('schedules and rechecks withdrawn grants against current access on the people queue', async () => {
    const client = fakeClient()
    const currentGrants = vi.fn(async () => new Map([['rooms/1', new Set(['u3'])]]))
    const relay = relayJobs({
      client, report: vi.fn(), requestBytes,
      sessionEnd: async () => undefined, moves: async () => [], departures: async () => [], settle: async () => {},
      people: peopleAccess, currentGrants,
    })
    const [peopleSend, , , recheck] = relay.jobs
    const delayed = vi.spyOn(recheck!, 'enqueueMany').mockResolvedValue([])
    const remove = { kind: 'remove' as const, channel: 'rooms/1', users: ['u3', 'u4'] }
    const publish = { kind: 'publish' as const, id: 'notice', channel: 'rooms/1', event: 'change', payload: {} }
    const started = Date.now()
    await peopleSend!.options.run({ commands: [remove, publish] } as never, { db, job: { id: 'send-1' } } as never)
    expect(delayed).toHaveBeenCalledExactlyOnceWith(db, [{ payload: { removals: [remove] }, options: { key: 'send-1:0', runAt: expect.any(Date) } }])
    expect(delayed.mock.calls[0]![1][0]!.options!.runAt!.getTime()).toBeGreaterThanOrEqual(started + 61_000)
    client.send.mockClear()
    await peopleSend!.options.run({ removals: [remove] } as never, context)
    expect(currentGrants).toHaveBeenCalledExactlyOnceWith(db, [remove])
    expect(client.send.mock.calls).toEqual([[{ ...remove, users: ['u4'] }]])
  })

  it('checks each queued grant when its turn arrives, skipping empty grants while keeping the order', async () => {
    const current = new Set(['left', 'kept'])
    const client = fakeClient(async (command) => {
      if (command.kind === 'remove') current.delete('left')
      return 1
    })
    const eligible = vi.fn(async (users: readonly string[]) => users.filter((user) => current.has(user)))
    const [send] = relayJobs({
      client, report: vi.fn(), requestBytes,
      sessionEnd: async () => undefined, moves: async () => [], departures: async () => [], settle: async () => {},
      people: { ...peopleAccess, eligible },
    }).jobs
    const remove = { kind: 'remove' as const, channel: 'rooms/1', users: ['left'] }
    const add = { kind: 'add' as const, channel: 'rooms/1', users: ['left', 'kept'] }
    const notice = { kind: 'publish' as const, id: 'notice', channel: 'rooms/1', event: 'change', payload: {} }
    await send!.options.run({ commands: [remove, add, { ...add, users: ['left'] }, notice] } as never, context)
    expect(client.send.mock.calls).toEqual([[remove], [{ ...add, users: ['kept'] }], [notice]])
    expect(eligible.mock.calls).toEqual([[['left', 'kept'], db], [['left'], db]])
  })

  it('registers only current jobs and leaves grants, withdrawals and rechecks for relay workers when the app has a people audience', () => {
    expect(relayJobs({ settle: async () => {}, departures: async () => [], client: fakeClient(), sessionEnd: async () => undefined, moves: async () => [], report: vi.fn(), requestBytes }).jobs.map(({ name }) => name)).toEqual(['relay.send', 'relay.close-sessions', 'relay.session-expiry', 'relay.people-recheck'])
    expect(idleRelayJobs(true)).toEqual([])
    expect(idleRelayJobs().map(({ name }) => name)).toEqual(['relay.close-sessions', 'relay.send'])
  })

  it('sends nothing for a move with no commands, and reports a notice of it over the relay limit instead of sending it', async () => {
    const client = fakeClient()
    const report = vi.fn()
    const add = { kind: 'add' as const, channel: 'channels/1', users: ['ann'] }
    const tooLarge = { kind: 'publish' as const, id: 'n1', channel: 'people', users: ['ann'], event: 'joined', payload: { channel: 'x'.repeat(requestBytes) } }
    const moves = vi.fn(async (_db: unknown, pairs: readonly { user: string }[]) => (pairs[0]?.user === 'ann' ? [add, tooLarge] : []))
    const [send] = relayJobs({ settle: async () => {}, departures: async () => [], client, sessionEnd: async () => undefined, moves, report, requestBytes }).jobs
    await send!.options.run({ members: [{ organization: 'o1', user: 'bob' }] } as never, { db, job: { id: 'job-2' } } as never)
    expect(client.send).not.toHaveBeenCalled()
    await send!.options.run({ members: [{ organization: 'o1', user: 'ann' }] } as never, { db, job: { id: 'job-3' } } as never)
    expect(moves).toHaveBeenLastCalledWith(db, [{ organization: 'o1', user: 'ann' }], 'job-3')
    expect(client.send.mock.calls).toEqual([[add]])
    expect(report).toHaveBeenCalledOnce()
  })

  it('queues commands in jobs of bounded size, and reports once the notices over the relay limit instead of queuing them', async () => {
    const report = vi.fn()
    const relay = relayJobs({ settle: async () => {}, departures: async () => [], client: fakeClient(), sessionEnd: async () => undefined, moves: async () => [], report, requestBytes: 100 })
    const enqueue = vi.spyOn(relay.jobs[0]!, 'enqueueMany').mockResolvedValue([])
    const small = { kind: 'add' as const, channel: 'c/1', users: ['ann'] }
    const large = { kind: 'publish' as const, id: 'n1', channel: 'c/2', event: 'change', payload: { key: 'x'.repeat(100) } }
    await relay.queue(db, [small, large, large, small])
    expect(enqueue).toHaveBeenCalledWith(db, [{ payload: { commands: [small, small] }, options: { group: 'relay' } }])
    expect(report).toHaveBeenCalledTimes(1)
    expect(report.mock.calls[0]![0].message).toMatch(/^Dropped 2 relay commands over the relay's request limit of 100 bytes, which it refuses; the first: publish to c\/2, \d+ bytes$/)
  })
})
