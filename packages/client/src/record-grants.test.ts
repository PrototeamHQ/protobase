import { expect, it } from 'vitest'
import { createClient } from './client'

it('sends the original key types and only opts into all records for an explicit wildcard key', async () => {
  const calls: unknown[] = []
  const fetch = (async (input, init) => {
    calls.push([String(input), init?.method, JSON.parse(String(init?.body))])
    return Response.json({ changed: true })
  }) as typeof globalThis.fetch
  const { recordGrants } = createClient({ fetch, baseUrl: '/example/api/v1' })
  const one = ['stock', ['*', '9007199254740993'], 'action:*']
  const all = ['projects', 5, 'stages', '*', 'action:publish']
  await recordGrants.change('grant', 'm1', one)
  await recordGrants.change('revoke', 'm1', all)
  expect(calls).toEqual([
    ['/example/api/record-grants/grant', 'POST', { memberId: 'm1', right: one, all: false }],
    ['/example/api/record-grants/revoke', 'POST', { memberId: 'm1', right: all, all: true }],
  ])
})
