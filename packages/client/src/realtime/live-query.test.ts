import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../problem'
import { RelayRefusal } from '../relay/relay-types'
import { liveQuery } from './live-query'

const setup = ({ tokens = ['t1', 't2', 't3'], refusals = [] as (string | undefined)[] } = {}) => {
  const joins: { topic: string; payload: { live: string; cursor?: string } }[] = []
  const relay = {
    joinLive: vi.fn(async (topic: string, payload: { live: string; cursor?: string }) => {
      joins.push({ topic, payload })
      const reason = refusals[joins.length - 1]
      if (reason) throw new RelayRefusal(reason)
    }),
    leaveLive: vi.fn(),
  }
  let reads = 0
  const heard = { changes: [] as unknown[][], joined: 0, failed: [] as string[] }
  const query = liveQuery({
    relay,
    topic: 'live:realtime-1',
    token: async () => tokens[reads++],
    onChanges: (changes) => heard.changes.push(changes),
    onJoined: () => void (heard.joined += 1),
    onFailed: (reason) => void heard.failed.push(reason),
  })
  return { query, relay, joins, heard }
}

describe('liveQuery', () => {
  it("joins its topic with its read's token and hands on each entry's changes", async () => {
    const { query, joins, heard } = setup()
    await query.join()
    query.hear('change', { id: 'r1', cursor: 'c1', changes: [{ operation: 'insert', key: { id: '1' } }] })
    expect(joins).toEqual([{ topic: 'live:realtime-1', payload: { live: 't1' } }])
    expect(heard).toEqual({ changes: [[{ operation: 'insert', key: { id: '1' } }]], joined: 1, failed: [] })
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

  it("fails with the relay's reason, the read's error or a read without a token, and waits out a dropped socket", async () => {
    const refused = setup({ refusals: ['changes_unavailable'] })
    await refused.query.join()
    expect(refused.heard.failed).toEqual(['changes_unavailable'])

    const dropped = setup({ refusals: ['disconnected'] })
    await dropped.query.join()
    expect(dropped.heard).toEqual({ changes: [], joined: 0, failed: [] })

    const tokenless = setup({ tokens: [] })
    await tokenless.query.join()
    expect(tokenless.heard.failed).toEqual(['the read of this table and filter gives no live token, so its changes cannot be followed'])

    const failed: string[] = []
    const invalid = new ApiError({ type: 'urn:problem:invalid-filter', title: 'Invalid filter', status: 400, detail: 'Field done is not filterable' })
    const refusedRead = liveQuery({ relay: setup().relay, topic: 'live:x', token: () => Promise.reject(invalid), onChanges: () => {}, onJoined: () => {}, onFailed: (reason) => void failed.push(reason) })
    await refusedRead.join()
    expect(failed).toEqual(['Field done is not filterable'])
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
