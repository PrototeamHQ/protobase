import { describe, expect, it } from 'vitest'
import type { ErrorEvent } from '@sentry/browser'
import { ApiError, FailedCall } from '@protobase/client'
import { browserEvent } from './browser-event'

const event = (more: Partial<ErrorEvent>): ErrorEvent => ({ type: undefined, ...more })

describe("the admin app's error report", () => {
  it('drops the query and fragment of every URL, an OAuth code and state included', () => {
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

  it("names a failed call by its method and path, and drops a report of a session that ended", () => {
    const failed = new FailedCall('POST', '/api/v1/orders')
    expect(browserEvent(event({ contexts: { os: { name: 'Linux' } } }), { originalException: failed }, false)?.contexts).toEqual({ os: { name: 'Linux' }, call: { method: 'POST', path: '/api/v1/orders' } })
    const ended = new ApiError({ type: 'urn:protobase:problem:unauthenticated', title: 'Unauthorized', status: 401 })
    expect(browserEvent(event({ message: 'x' }), { originalException: ended }, false)).toBeNull()
    const refused = new ApiError({ type: 'urn:protobase:problem:forbidden', title: 'Forbidden', status: 403 })
    expect(browserEvent(event({ message: 'x' }), { originalException: refused }, false)).not.toBeNull()
  })
})
