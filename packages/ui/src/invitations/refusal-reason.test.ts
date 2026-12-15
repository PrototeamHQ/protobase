import { describe, expect, it } from 'vitest'
import { refusalReason } from './refusal-reason'

describe('refusalReason', () => {
  it('words the refusals an address meets most', () => {
    expect(refusalReason({ code: 'INVALID_EMAIL', message: 'Invalid email' })).toBe('not an email address')
    expect(refusalReason({ code: 'USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION', message: 'User is already a member of this organization' })).toBe('already a member')
  })

  it("shows the server's own message for any other", () => {
    expect(refusalReason({ code: 'INVITATION_LIMIT_REACHED', message: 'Invitation limit reached' })).toBe('Invitation limit reached')
  })
})
