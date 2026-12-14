import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import type { Caller } from '../api-keys/resolve-caller'
import { createErrorHandler } from '../error-handler'
import { unauthorized } from '../problem'
import { broadcastApi } from './broadcast-api'
import type { Publication } from './broadcast-hub'
import type { ChannelAccess } from './channel-access'
import { realtimeLimits } from './realtime-limits'

const anon: Caller = { role: 'anon', claims: { role: 'anon' } }

// A caller with the key `app`; the access lets it send on the private topic `open` alone, and `broken`'s policy fails.
const setup = () => {
  const reported: unknown[] = []
  const checked: string[] = []
  const sent: Publication[] = []
  const access: ChannelAccess = {
    read: async () => new Map(),
    write: async (_caller, topic) => {
      checked.push(topic)
      if (topic === 'broken') throw Object.assign(new Error('policy raised'), { code: 'P0001' })
      return topic === 'open'
    },
  }
  const caller = async (request: Request) => {
    if (request.headers.get('apikey') !== 'app') throw unauthorized('The apikey header holds no key of this app')
    return anon
  }
  // The relay keeps `presence` for itself, and refuses it.
  const relayed = async (publications: readonly Publication[]) => {
    sent.push(...publications.filter(({ event }) => event !== 'presence'))
    return publications.filter(({ event }) => event === 'presence')
  }
  const app = new Hono().route('/api/broadcast', broadcastApi({ caller, access, report: (error) => void reported.push(error), relayed, now: () => 0 }))
  app.onError(createErrorHandler((error) => { throw error }))
  const post = (path: string, body: BodyInit, type = 'application/json', apikey = 'app') => app.request(path, { method: 'POST', headers: { apikey, 'content-type': type }, body })
  const batch = (messages: unknown[], apikey?: string) => post('/api/broadcast', JSON.stringify({ messages }), 'application/json', apikey)
  // What reached the relay, as topic, event and payload.
  const heard = () => sent.map(({ topic, event, payload, private: isPrivate }) => [topic, event, payload, isPrivate])
  return { reported, checked, heard, post, batch }
}

describe('broadcastApi', () => {
  it('sends a batch to the relay, and answers 202', async () => {
    const { heard, batch } = setup()
    const response = await batch([{ topic: 'room', event: 'hi', payload: { n: 1 } }, { topic: 'other', event: 'yo', payload: {} }])
    expect(response.status).toBe(202)
    expect(await response.text()).toBe('')
    expect(heard()).toEqual([['realtime:room', 'hi', { n: 1 }, false], ['realtime:other', 'yo', {}, false]])
  })

  it('refuses a request without a key of the app with 401, and sends nothing', async () => {
    const { heard, batch } = setup()
    expect((await batch([{ topic: 'room', event: 'hi', payload: {} }], 'other')).status).toBe(401)
    expect(heard()).toEqual([])
  })

  it("refuses a batch over the topic's rate with 429, a body over 256 KiB with 413 and a bad message with 422, sending none of them", async () => {
    const { heard, batch, post } = setup()
    const fill = Array.from({ length: realtimeLimits.topicBroadcastsPerSecond - 1 }, (_, n) => ({ topic: 'room', event: 'fill', payload: { n } }))
    expect((await batch(fill)).status).toBe(202)
    const over = await batch([{ topic: 'other', event: 'hi', payload: {} }, { topic: 'room', event: 'a', payload: {} }, { topic: 'room', event: 'b', payload: {} }])
    expect([over.status, (await over.json()).message]).toEqual([429, 'Too many messages per second on this topic'])
    const big = await batch([{ topic: 'other', event: 'hi', payload: { text: 'x'.repeat(realtimeLimits.maxFrameBytes) } }])
    expect(big.status).toBe(413)
    expect((await batch([{ topic: 'other', event: 'hi', payload: {} }, { topic: 'other', payload: {} }])).status).toBe(422)
    expect((await post('/api/broadcast', 'not json')).status).toBe(400)
    expect((await post('/api/broadcast', '{}', 'text/plain')).status).toBe(415)
    expect(heard()).toHaveLength(realtimeLimits.topicBroadcastsPerSecond - 1)
  })

  it('sends a private message of a topic the caller may send on, a public one always, and drops the others', async () => {
    const { heard, batch, checked, reported } = setup()
    const response = await batch([
      { topic: 'open', event: 'a', payload: {}, private: true },
      { topic: 'open', event: 'b', payload: {}, private: true },
      { topic: 'closed', event: 'c', payload: {}, private: true },
      { topic: 'broken', event: 'd', payload: {}, private: true },
      { topic: 'closed', event: 'e', payload: {} },
    ])
    expect(response.status).toBe(202)
    expect(heard()).toEqual([['realtime:open', 'a', {}, true], ['realtime:open', 'b', {}, true], ['realtime:closed', 'e', {}, false]])
    expect(checked).toEqual(['open', 'closed', 'broken'])
    expect(reported).toEqual([expect.objectContaining({ code: 'P0001' })])
  })

  it('sends one message by its path, refuses a binary one with 415 and a private one the caller may not send with 403', async () => {
    const { heard, post } = setup()
    expect((await post('/api/broadcast/room/events/hi', JSON.stringify({ n: 1 }))).status).toBe(202)
    expect((await post('/api/broadcast/room/events/bin', new Uint8Array([1, 2, 3]), 'application/octet-stream')).status).toBe(415)
    const refused = await post('/api/broadcast/closed/events/hi?private=true', '{}')
    expect([refused.status, (await refused.json()).message]).toEqual([403, 'Unauthorized'])
    expect((await post('/api/broadcast/room/events/hi', '[1]')).status).toBe(422)
    expect((await post('/api/broadcast/room/events/hi', 'hi', 'text/plain')).status).toBe(415)
    expect(heard()).toEqual([['realtime:room', 'hi', { n: 1 }, false]])
  })

  it('answers 422 for a message the relay refused, after a batch sent its others', async () => {
    const { heard, post, batch } = setup()
    const one = await post('/api/broadcast/room/events/presence', '{}')
    expect([one.status, (await one.json()).message]).toEqual([422, 'The relay refused the messages of the events presence, such as of a name it keeps for itself'])
    const some = await batch([{ topic: 'room', event: 'presence', payload: {} }, { topic: 'room', event: 'hi', payload: {} }])
    expect([some.status, (await some.json()).message]).toEqual([422, 'The relay refused the messages of the events presence, such as of a name it keeps for itself; it sent the others'])
    expect(heard()).toEqual([['realtime:room', 'hi', {}, false]])
  })
})
