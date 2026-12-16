import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { checkRelease, releaseIdOf } from './release-check'

const input = { apiOrigin: 'https://shop.example.com', now: () => 1797453239000 }
const statement = '{"payload":"7b7d","signature":"00"}'
const idOf = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16)

describe('checkRelease', () => {
  it("asks for the server's statement afresh, without credentials, and names its release by the statement's sha256", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(statement))
    expect(await checkRelease(fetch, input)).toBe(idOf(statement))
    const [url, init] = fetch.mock.calls[0]!
    expect(url).toBe('https://shop.example.com/api/mobile/release.json?t=1797453239000')
    expect(init).toMatchObject({ credentials: 'omit', cache: 'no-store' })
    expect(init?.signal).toBeInstanceOf(AbortSignal)
  })

  it('is none without a release, for a 503 while the server starts, a bare 500, an empty body or one larger than the guard reads', async () => {
    const answers = [
      new Response('', { status: 404 }),
      new Response('', { status: 503, headers: { 'retry-after': '30' } }),
      new Response('', { status: 500 }),
      new Response(''),
      new Response(new Uint8Array(1024 * 1024 + 1)),
    ]
    for (const response of answers) expect(await checkRelease(async () => response, input)).toBeUndefined()
  })

  it('is none without a network, or when the server does not answer in time', async () => {
    expect(await checkRelease(async () => Promise.reject(new TypeError('Failed to fetch')), input)).toBeUndefined()
    expect(await checkRelease(async () => Promise.reject(new DOMException('timed out', 'TimeoutError')), input)).toBeUndefined()
  })

  it('throws what is no missing answer', async () => {
    await expect(checkRelease(async () => Promise.reject(new RangeError('bug')), input)).rejects.toThrow('bug')
  })
})

describe('releaseIdOf', () => {
  it('is the first 16 hex digits of the sha256, as the guard and the server name a release', async () => {
    expect(await releaseIdOf(new TextEncoder().encode(statement).buffer as ArrayBuffer)).toBe(idOf(statement))
  })
})
