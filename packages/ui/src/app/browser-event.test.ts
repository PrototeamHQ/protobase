import { describe, expect, it } from 'vitest'
import type { ErrorEvent } from '@sentry/browser'
import { ApiError, FailedCall, createClient } from '@protobase/client'
import { browserEvent } from './browser-event'

const event = (more: Partial<ErrorEvent>): ErrorEvent => ({ type: undefined, ...more })

describe("the admin app's error report", () => {
  it("drops the query and fragment of the request's URL and of a breadcrumb's url, from and to, an OAuth code and state included", () => {
    const sent = browserEvent(
      event({
        request: { url: 'https://app.example.com/-/sign-in/callback?code=abc&state=xyz#done' },
        breadcrumbs: [
          { category: 'navigation', data: { from: '/orders?filter=open', to: '/orders/7?tab=notes#top' } },
          { category: 'fetch', data: { url: '/api/v1/orders?code=1', method: 'GET', status_code: 200 } },
        ],
      }),
      {},
      false,
    )
    expect(sent).toEqual({
      type: undefined,
      request: { url: 'https://app.example.com/-/sign-in/callback' },
      breadcrumbs: [
        { category: 'navigation', data: { from: '/orders', to: '/orders/7' } },
        { category: 'fetch', data: { url: '/api/v1/orders', method: 'GET', status_code: 200 } },
      ],
    })
  })

  it("sends no request cookies, body or query string, and scrubs credentials by name and inside text", () => {
    const sent = browserEvent(
      event({
        message: 'could not reach https://user:hunter2@db.example.com with Bearer abc.def',
        request: { url: 'https://app.example.com/orders', method: 'POST', cookies: { sid: 's' }, data: { password: 'p' }, query_string: 'code=abc', headers: { 'content-type': 'text/plain' } },
        extra: { signup_code: 's', private_key: 'k', dsn: 'https://key@errors.example.com/1', note: 'kept' },
      }),
      {},
      false,
    )
    expect(sent).toEqual({
      type: undefined,
      message: 'could not reach https://user:[Filtered]@db.example.com with Bearer [Filtered]',
      request: { url: 'https://app.example.com/orders', method: 'POST', headers: { 'content-type': 'text/plain' } },
      extra: { signup_code: '[Filtered]', private_key: '[Filtered]', dsn: '[Filtered]', note: 'kept' },
    })
  })

  it('keeps URL queries and the query string only when the app keeps them, their credentials still filtered', () => {
    const sent = browserEvent(event({ request: { url: 'https://app.example.com/cb?code=abc&page=2', query_string: 'code=abc&page=2', cookies: { sid: 's' } } }), {}, true)
    expect(sent?.request).toEqual({ url: 'https://app.example.com/cb?code=[Filtered]&page=2', query_string: 'code=[Filtered]&page=2' })
  })

  it('names a failed call by its method and path, never a query or fragment its path holds', () => {
    const failed = new FailedCall('POST', '/api/v1/functions/export?code=abc#top')
    expect(browserEvent(event({ contexts: { os: { name: 'Linux' } } }), { originalException: failed }, false)?.contexts).toEqual({ os: { name: 'Linux' }, call: { method: 'POST', path: '/api/v1/functions/export' } })
  })

  it("drops the report of the refusal that ended the app's own session, and keeps another API's 401", async () => {
    const unauthorized = (async () => new Response(JSON.stringify({ type: 'urn:protobase:problem:unauthenticated', title: 'Unauthorized', status: 401 }), { status: 401, headers: { 'content-type': 'application/problem+json' } })) as typeof fetch
    const own = createClient({ fetch: unauthorized, token: async () => 'token', onUnauthenticated: () => {} })
    const ended = await own.invoke('orders').catch((error: unknown) => error)
    expect(ended).toBeInstanceOf(ApiError)
    expect(browserEvent(event({ message: 'x' }), { originalException: ended }, false)).toBeNull()
    // A source API signs nobody out, so its 401 is reported
    const source = createClient({ fetch: unauthorized, token: async () => 'token' })
    const refused = await source.invoke('orders').catch((error: unknown) => error)
    expect(browserEvent(event({ message: 'x' }), { originalException: refused }, false)).not.toBeNull()
    expect(browserEvent(event({ message: 'x' }), { originalException: new ApiError({ type: 'urn:protobase:problem:unauthenticated', title: 'Unauthorized', status: 401 }) }, false)).not.toBeNull()
  })
})
