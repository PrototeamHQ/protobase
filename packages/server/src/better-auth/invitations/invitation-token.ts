import { createHmac } from 'node:crypto'
import { deriveKey } from '../../secrets/derive-key'
import { sameSecret } from '../../secrets/same-secret'

// The token of an emailed invitation link, to the app or to an organization: the invitation's id with a signature over
// the id and its expiry, keyed by a key derived from the auth secret. Members read invitation ids (Better Auth's `list-invitations`), so the
// id alone must not accept an invitation; with the signature it can only come from the email. Resending moves the expiry, which voids the old link;
// revoking cancels the invitation, which the endpoints check.

const signature = (secret: string, id: string, expiresAt: Date) =>
  createHmac('sha256', deriveKey(secret, 'protobase invitation')).update(`invitation:${id}:${new Date(expiresAt).getTime()}`).digest('base64url')

export const invitationToken = async (secret: string, invitation: { id: string; expiresAt: Date }) => `${invitation.id}.${signature(secret, invitation.id, invitation.expiresAt)}`

/** The invitation id a token names; the signature is checked against the stored expiry with `verifyInvitationToken`. */
export const invitationIdOf = (token: string) => {
  const dot = token.lastIndexOf('.')
  return dot > 0 ? token.slice(0, dot) : undefined
}

export const verifyInvitationToken = async (secret: string, token: string, invitation: { id: string; expiresAt: Date }) =>
  sameSecret(token, await invitationToken(secret, invitation))

/** The link in the email: the app's invitation page with the token. */
export const invitationLink = (pageUrl: string, token: string) => `${pageUrl}?token=${encodeURIComponent(token)}`

/** Why a link's token finds no pending invitation, of either kind: the body of its 400. */
export const invalidInvitation = { code: 'INVITATION_INVALID', message: 'This invitation link is not valid any more: it was used, revoked, replaced by a newer one, or it expired.' }
