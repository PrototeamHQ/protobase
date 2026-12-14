import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { keyFromPath } from './key'
import type { Entry } from './registry'

const entry = { name: 'orders', keyTypes: ['text'] } as unknown as Entry

describe('keyFromPath', () => {
  it.each(['2026/001', 'part?draft=1', 'a#b', '50%', 'a%2Fb', 'x,y', 'plain'])('reads the percent-encoded single key %s, for a record, its document and a custom method', async (key) => {
    const read: unknown[] = []
    const app = new Hono()
      .get('/:resource/:key', (c) => (read.push(...keyFromPath(c, entry)), c.json({})))
      .get('/:parent/:key/:target', (c) => (read.push(...keyFromPath(c, entry)), c.json({})))
      .post('/:resource/:key', (c) => (read.push(...keyFromPath(c, entry, ':undelete')), c.json({})))
    const path = `/orders/${encodeURIComponent(key)}`
    await app.request(path)
    await app.request(`${path}/pdf`)
    await app.request(`${path}:undelete`, { method: 'POST' })
    expect(read).toEqual([key, key, key])
  })
})
