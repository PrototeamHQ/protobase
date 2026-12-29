import { APIError } from 'better-auth/api'
import { expect, it } from 'vitest'
import type { FinishedRequest } from '../mcp/revoke-grants'
import { devicesToEnd } from './authorize-device-plugin'

const finished = (path: string, returned: unknown = {}, body: unknown = {}) => ({ path, body, context: { returned, session: { user: { id: 'u1' } } } }) as unknown as FinishedRequest

it('ends what a person authorized when they turn the second step off, change their password or sign out everywhere', () => {
  for (const path of ['/two-factor/disable', '/change-password', '/revoke-other-sessions']) expect([path, devicesToEnd(finished(path, {}, { revokeOtherSessions: true }))]).toEqual([path, 'u1'])
})

it('ends it when an admin ends their sessions', () => {
  expect(devicesToEnd(finished('/admin/revoke-user-sessions', {}, { userId: 'u2' }))).toBe('u2')
})

it('leaves it alone when the request was refused', () => {
  const refused = new APIError('BAD_REQUEST', { message: 'Wrong password' })
  for (const path of ['/two-factor/disable', '/change-password']) expect(devicesToEnd(finished(path, refused))).toBeUndefined()
})
