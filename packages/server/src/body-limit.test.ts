import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { limitBody } from './body-limit'
import { createErrorHandler } from './error-handler'

const app = new Hono()
app.onError(createErrorHandler())
app.post('/', limitBody(8), async (c) => c.text(await c.req.text()))

const streamed = (text: string) => new Request('http://localhost/', { method: 'POST', body: new Blob([text]).stream(), duplex: 'half' } as RequestInit)

describe('limitBody', () => {
  it('passes a body of at most the limit on', async () => {
    expect(await (await app.request('/', { method: 'POST', body: '12345678' })).text()).toBe('12345678')
    expect(await (await app.request(streamed('12345678'))).text()).toBe('12345678')
  })

  it('refuses a larger one with a 413, declared or streamed without its length', async () => {
    const declared = await app.request('/', { method: 'POST', body: '123456789', headers: { 'content-length': '9' } })
    expect([declared.status, await declared.json()]).toEqual([413, expect.objectContaining({ detail: 'The body is larger than 8 bytes' })])
    expect((await app.request(streamed('123456789'))).status).toBe(413)
  })
})
