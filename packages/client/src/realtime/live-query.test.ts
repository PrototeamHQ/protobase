import { describe, expect, it, vi } from 'vitest'
import { RelayRefusal } from '../relay/relay-types'
import { liveQuery } from './live-query'
import { ReadRefused, type LiveRead } from './supabase-rest'

const columns = { key: ['id'], columns: { id: 'int8', title: 'text' } }

const setup = ({ reads = [{ token: 't1', columns }, { token: 't2' }, { token: 't3' }] as LiveRead[], refusals = [] as (string | undefined)[] } = {}) => {
  const joins: { topic: string; payload: { live: string; cursor?: string } }[] = []
  const relay = {
    joinLive: vi.fn(async (topic: string, payload: { live: string; cursor?: string }) => {
      joins.push({ topic, payload })
      const reason = refusals[joins.length - 1]
      if (reason) throw new RelayRefusal(reason)
    }),
    leaveLive: vi.fn(),
  }
  let count = 0
  const heard = { changes: [] as unknown[][], joined: 0, failed: [] as string[], columns: [] as unknown[], unavailable: [] as unknown[] }
  const query = liveQuery({
    relay,
    topic: 'live:realtime-1',
    read: async () => reads[count++] ?? {},
    onColumns: (named) => void heard.columns.push(named),
    onChanges: (changes) => heard.changes.push(changes),
    onJoined: () => void (heard.joined += 1),
    onFailed: (reason) => void heard.failed.push(reason),
    onUnavailable: (unavailable) => void heard.unavailable.push(unavailable),
  })
  return { query, relay, joins, heard }
}

describe('liveQuery', () => {
  it("joins its topic with its read's token, learns the table's columns, and hands on each entry's changes", async () => {
    const { query, joins, heard } = setup()
    await query.join()
    query.hear('change', { id: 'r1', cursor: 'c1', changes: [{ operation: 'insert', key: { id: '1' } }] })
    expect(joins).toEqual([{ topic: 'live:realtime-1', payload: { live: 't1' } }])
    expect(heard).toMatchObject({ changes: [[{ operation: 'insert', key: { id: '1' } }]], joined: 1, failed: [], columns: [columns] })
  })

  it('joins again with a fresh token after the last cursor once the token expired, or when joined again', async () => {
    const { query, joins } = setup()
    await query.join()
    query.hear('change', { id: 'r1', cursor: 'c1', changes: [] })
    query.hear('phx_close', { reason: 'expired' })
    await vi.waitFor(() => expect(joins).toHaveLength(2))
    await query.join()
    expect(joins.map((join) => join.payload)).toEqual([{ live: 't1' }, { live: 't2', cursor: 'c1' }, { live: 't3', cursor: 'c1' }])
  })

  it('starts from a new read after a gap, and stops on a revoked session', async () => {
    const { query, joins, heard } = setup()
    await query.join()
    query.hear('change', { id: 'r1', cursor: 'c1', changes: [] })
    query.hear('phx_close', { reason: 'gap' })
    await vi.waitFor(() => expect(joins).toHaveLength(2))
    query.hear('phx_close', { reason: 'revoked' })
    expect(joins.at(-1)!.payload).toEqual({ live: 't2' })
    expect(heard.failed).toEqual(['the sign-in session ended'])
  })

  it('says why a read gives no token, so the table is read again instead', async () => {
    const unavailable = { table: 'public.docs', policy: 'members', class: 'B' as const, reason: 'its policy "members" reads other rows with EXISTS (...)', hint: 'Compare the row with a claim.' }
    const { query, joins, heard } = setup({ reads: [{ unavailable, columns }] })
    await query.join()
    expect(joins).toEqual([])
    expect(heard).toMatchObject({ unavailable: [unavailable], columns: [columns], joined: 0 })
  })

  it("fails with the relay's reason or the read's error, and waits out a dropped socket", async () => {
    const refused = setup({ refusals: ['changes_unavailable'] })
    await refused.query.join()
    expect(refused.heard.failed).toEqual(['changes_unavailable'])

    const dropped = setup({ refusals: ['disconnected'] })
    await dropped.query.join()
    expect(dropped.heard).toMatchObject({ joined: 0, failed: [] })

    const failed: string[] = []
    const refusedRead = liveQuery({ relay: setup().relay, topic: 'live:x', read: () => Promise.reject(new ReadRefused('column "nope" does not exist')), onColumns: () => {}, onChanges: () => {}, onJoined: () => {}, onFailed: (reason) => void failed.push(reason), onUnavailable: () => {} })
    await refusedRead.join()
    expect(failed).toEqual(['column "nope" does not exist'])
  })

  it('leaves its topic when stopped and hears nothing after', async () => {
    const { query, relay, heard } = setup()
    await query.join()
    query.stop()
    query.hear('change', { id: 'r1', cursor: 'c1', changes: [{ operation: 'insert', key: { id: '1' } }] })
    expect(relay.leaveLive).toHaveBeenCalledWith('live:realtime-1')
    expect(heard.changes).toEqual([])
  })
})
