import type { DpopReplayStore } from 'better-auth/oauth2'
import type { SingleUse } from '../limits/single-use'

/** The DPoP proofs reserved as single-use keys (`used`): each proof's key works once, on whichever process checks it first. */
export const dpopReplays = (used: SingleUse): DpopReplayStore => ({
  reserve: ({ key, expiresAt }) => used.claim(`dpop|${key}`, expiresAt.getTime()),
})
