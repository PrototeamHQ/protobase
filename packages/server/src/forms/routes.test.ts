import { Hono } from 'hono'
import { describe, expect, it, vi } from 'vitest'
import { maxUnauthenticatedBodyBytes } from '../body-limit'
import type { Deps } from '../deps'
import { createErrorHandler } from '../error-handler'
import { formRoutes } from './routes'
import type { FormsRuntime } from './runtime'

const streamed = (text: string) =>
  new Request('http://localhost/contact', { method: 'POST', headers: { 'content-type': 'application/json' }, body: new Blob([text]).stream(), duplex: 'half' } as RequestInit)

describe('formRoutes body limit', () => {
  it('refuses a submission larger than the limit with 413 before parsing or checking the caller', async () => {
    const authenticate = vi.fn()
    const take = vi.fn()
    const verify = vi.fn()
    const app = new Hono()
    app.onError(createErrorHandler())
    app.route('/', formRoutes({ limiter: { take } } as unknown as Deps, { forms: new Map(), sources: [], challenges: { verify } } as unknown as FormsRuntime, authenticate))

    const oversized = JSON.stringify({ values: { message: 'x'.repeat(maxUnauthenticatedBodyBytes) } })
    const declared = await app.request('/contact', { method: 'POST', headers: { 'content-type': 'application/json', 'content-length': String(oversized.length) }, body: oversized })
    expect(declared.status).toBe(413)
    expect(await declared.json()).toMatchObject({ title: 'Payload Too Large', detail: `The body is larger than ${maxUnauthenticatedBodyBytes} bytes` })

    const unmeasured = await app.request(streamed(oversized))
    expect(unmeasured.status).toBe(413)

    expect(authenticate).not.toHaveBeenCalled()
    expect(take).not.toHaveBeenCalled()
    expect(verify).not.toHaveBeenCalled()
  })
})
