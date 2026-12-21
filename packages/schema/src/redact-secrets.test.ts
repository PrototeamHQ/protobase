import { describe, expect, it } from 'vitest'
import { redactSecrets } from './redact-secrets'

describe('redactSecrets', () => {
  it('filters credential headers and cookies, and keeps the rest', () => {
    const request = {
      method: 'POST',
      headers: { authorization: 'Bearer abc', cookie: 'session=1', 'x-api-key': 'k', 'content-type': 'application/json' },
      cookies: { anything: 'x' },
    }
    expect(redactSecrets({ request })).toEqual({
      request: { method: 'POST', headers: { authorization: '[Filtered]', cookie: '[Filtered]', 'x-api-key': '[Filtered]', 'content-type': 'application/json' }, cookies: '[Filtered]' },
    })
  })

  it('filters passwords and tokens at any depth, in objects and in lists of pairs', () => {
    expect(redactSecrets({ extra: { body: { email: 'a@example.com', password: 'p', refresh_token: 't' } } })).toEqual({ extra: { body: { email: 'a@example.com', password: '[Filtered]', refresh_token: '[Filtered]' } } })
    expect(redactSecrets({ headers: [['Authorization', 'Basic x'], ['Accept', '*/*']] })).toEqual({ headers: [['Authorization', '[Filtered]'], ['Accept', '*/*']] })
  })

  it('filters secret query parameters of URLs and query strings', () => {
    expect(redactSecrets({ url: 'https://app.example.com/files/a.png?r=bikes&sig=abc&token=t#top', query_string: 'page=2&api_key=k' })).toEqual({
      url: 'https://app.example.com/files/a.png?r=bikes&sig=[Filtered]&token=[Filtered]#top',
      query_string: 'page=2&api_key=[Filtered]',
    })
    expect(redactSecrets({ breadcrumbs: [{ category: 'fetch', data: { url: '/api/v1/bikes?filter=x' } }] })).toEqual({ breadcrumbs: [{ category: 'fetch', data: { url: '/api/v1/bikes?filter=x' } }] })
  })

  it('filters codes, private keys and DSNs by name, and keeps a status code', () => {
    expect(redactSecrets({ extra: { code: '123456', signup_code: 's', private_key: 'k', dsn: 'https://key@errors.example.com/1', status_code: 502 } })).toEqual({ extra: { code: '[Filtered]', signup_code: '[Filtered]', private_key: '[Filtered]', dsn: '[Filtered]', status_code: 502 } })
  })

  it('filters the credentials written inside any text', () => {
    expect(redactSecrets({ message: 'connect postgres://app:hunter2@db:5432/app failed' })).toEqual({ message: 'connect postgres://app:[Filtered]@db:5432/app failed' })
    expect(redactSecrets({ message: 'connect redis://:hunter2@cache:6379 failed' })).toEqual({ message: 'connect redis://:[Filtered]@cache:6379 failed' })
    // A port before a query that holds an @ is no password
    expect(redactSecrets({ message: 'see https://host:8080?email=a@b and https://host:8080/x#a@b' })).toEqual({ message: 'see https://host:8080?email=a@b and https://host:8080/x#a@b' })
    expect(redactSecrets({ extra: { said: 'sent Bearer abc.def-ghi and Basic dXNlcjpwYXNz' } })).toEqual({ extra: { said: 'sent Bearer [Filtered] and Basic [Filtered]' } })
    expect(redactSecrets({ breadcrumbs: [{ message: 'went to /oauth/callback?code=abc&state=xyz&next=%2F' }] })).toEqual({ breadcrumbs: [{ message: 'went to /oauth/callback?code=[Filtered]&state=[Filtered]&next=%2F' }] })
    expect(redactSecrets({ url: 'https://app.example.com/cb?code=abc&state=xyz' })).toEqual({ url: 'https://app.example.com/cb?code=[Filtered]&state=[Filtered]' })
  })

  it('leaves a value without secrets as it is', () => {
    const event = { message: 'boom', exception: { values: [{ type: 'Error', value: 'boom', stacktrace: { frames: [{ filename: 'a.ts', lineno: 3 }] } }] }, tags: ['a', 'b'] }
    expect(redactSecrets(event)).toEqual(event)
    expect(redactSecrets('text')).toBe('text')
  })
})
