import { describe, expect, it } from 'vitest'
import { createTransport } from './transport'
import { FailedCall } from './failed-call'

const refusing = (when: 'call' | 'read') => (async () => {
  if (when === 'call') throw new TypeError('Failed to fetch')
  const response = new Response('{}')
  Object.defineProperty(response, 'json', { value: () => Promise.reject(new TypeError('network error')), configurable: true })
  return response
}) as typeof fetch

describe('a call that fails on the network', () => {
  it('throws a FailedCall naming its method and path, never its query, with the browser error as its cause', async () => {
    const send = createTransport({ fetch: refusing('call') })
    const failure = await send({ method: 'POST', path: '/orders', query: '?code=secret' }).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(FailedCall)
    expect(failure).toBeInstanceOf(TypeError)
    expect(failure).toMatchObject({ method: 'POST', path: '/api/v1/orders', message: 'Failed to fetch' })
    expect((failure as Error).cause).toBeInstanceOf(TypeError)
    // The stack is the caller's, which the browser's own error lacks
    expect((failure as Error).stack).toContain('failed-call.test')
  })

  it('throws one too when the answer fails while it is read', async () => {
    const response = await createTransport({ fetch: refusing('read') })({ method: 'GET', path: '/orders' })
    await expect(response.json()).rejects.toMatchObject({ name: 'TypeError', method: 'GET', path: '/api/v1/orders', message: 'network error' })
  })

  it('leaves an abort, and an error that is not the network, as they are', async () => {
    const aborted = new DOMException('The operation was aborted.', 'AbortError')
    const send = createTransport({ fetch: (async () => Promise.reject(aborted)) as typeof fetch })
    await expect(send({ method: 'GET', path: '/orders' })).rejects.toBe(aborted)
  })

  it("leaves a response whose readers cannot be replaced as it is, such as a frozen one of the caller's fetch", async () => {
    // A response-like object of its own, not the global Response, which a server library may swap for a class whose
    // readers write to the response
    const frozen = Object.freeze({ ok: true, status: 200, headers: new Headers(), json: async () => ({ ok: true }) })
    const response = await createTransport({ fetch: (async () => frozen) as unknown as typeof fetch })({ method: 'GET', path: '/orders' })
    expect(response).toBe(frozen)
    expect(await response.json()).toEqual({ ok: true })
  })
})
