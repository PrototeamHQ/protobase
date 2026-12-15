import { text } from './messages'

type Id = Parameters<typeof text>[0]

// Better Auth's codes for an address an invitation cannot go to; anything else shows the server's own message.
const reasons: Record<string, Id> = {
  INVALID_EMAIL: 'notAnAddress',
  USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION: 'alreadyMember',
  USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION: 'alreadyInvited',
}

/** Why the server refused to invite an address, in words for the person inviting. */
export const refusalReason = (refused: { code: string; message: string }) => {
  const id = reasons[refused.code]
  return id ? text(id) : refused.message
}
