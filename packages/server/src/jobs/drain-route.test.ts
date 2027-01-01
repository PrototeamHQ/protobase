import { expect, it } from 'vitest'
import { drainPath, jobsDrainApp } from './drain-route'
import type { JobsRuntime } from './runtime'

const token = 'operator-token'
const runtime = { works: true, drain: async () => ({ drained: true, remaining: 0, nextDue: undefined }) } as unknown as JobsRuntime
const drain = (authorization?: string) => jobsDrainApp({ runtime, token }).request(drainPath, { method: 'POST', headers: authorization === undefined ? {} : { authorization } })

it('takes the operator token as a bearer token alone', async () => {
  expect((await drain(`Bearer ${token}`)).status).toBe(200)
  expect((await drain(`bearer ${token}`)).status).toBe(200)
  for (const header of [undefined, token, `Basic ${token}`, `Bearer ${token}x`]) expect((await drain(header)).status).toBe(401)
})
