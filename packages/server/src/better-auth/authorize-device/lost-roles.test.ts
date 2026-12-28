import { expect, it } from 'vitest'
import { APIError } from 'better-auth/api'
import { changedMember } from './lost-roles'

it('names the member whose roles or membership a request changed, and nobody when it failed', () => {
  // Setting app roles and removing a member answer `{ member }`, leaving answers the member itself.
  expect(changedMember({ member: { id: 'm-1', userId: 'u-1' } })).toBe('u-1')
  expect(changedMember({ id: 'm-1', userId: 'u-1' })).toBe('u-1')
  expect(changedMember(new APIError('FORBIDDEN'))).toBeUndefined()
  expect(changedMember(undefined)).toBeUndefined()
})
