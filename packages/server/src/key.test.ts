import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { canonicalKey, keyFromPath } from './key'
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

  it('reads a composite key by its parts, each percent-encoded', async () => {
    const lines = { name: 'lines', keyTypes: ['text', 'integer'] } as unknown as Entry
    const app = new Hono().get('/:resource/:key', (c) => c.json(keyFromPath(c, lines)))
    expect(await (await app.request('/lines/a%2Fb%2C%2050%25,2')).json()).toEqual(['a/b, 50%', 2])
  })
})

describe('canonicalKey', () => {
  const uuid = '0b6f7f0e-3f5d-4d0a-9c8e-1f2a3b4c5d6e'

  it.each([
    [['integer'], '7', [7]],
    [['integer'], '-7', [-7]],
    [['bigint'], '9223372036854775807', ['9223372036854775807']],
    [['uuid'], uuid, [uuid]],
    [['text'], 'a,b/c', ['a,b/c']],
    [['text', 'integer'], 'a%2Cb,7', ['a,b', 7]],
  ] as const)('reads a key of %j as the API writes it: %s', (keyTypes, raw, key) => {
    expect(canonicalKey({ keyTypes: [...keyTypes] }, raw)).toEqual(key)
  })

  it.each([
    [['integer'], 'abc'],
    [['integer'], '07'],
    [['integer'], '2147483648'],
    [['bigint'], '07'],
    [['bigint'], '9223372036854775808'],
    [['uuid'], uuid.toUpperCase()],
    [['uuid'], '7'],
    [['text'], 'a\0b'],
    [['integer', 'integer'], '7'],
    [['text', 'integer'], 'a%2cb,7'],
  ] as const)('takes nothing else for a key of %j: %s', (keyTypes, raw) => {
    expect(canonicalKey({ keyTypes: [...keyTypes] }, raw)).toBeUndefined()
  })
})
