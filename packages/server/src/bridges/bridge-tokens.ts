import { randomBytes } from 'node:crypto'
import type { CallerParts } from '../functions/same-caller'
import type { SingleUse } from '../limits/single-use'

/** How long a bridge token opens its bridge after it is issued: long enough for a client to open the socket at once. */
export const openWithinMs = 30_000

/** The bridge a token opens, for whom, and when that bridge closes. */
export type BridgeGrant = { caller: CallerParts; target: string; host: string; port: number; expiresAt: number }

const keyOf = (token: string) => `bridge|${token}`

// Only what `sameCaller` compares of the caller is kept, as JSON.
const kept = ({ caller, target, host, port, expiresAt }: BridgeGrant): BridgeGrant => ({
  caller: { user: { id: caller.user.id, roles: caller.user.roles }, ...(caller.tenant !== undefined && { tenant: caller.tenant }), ...(caller.organization && { organization: { id: caller.organization.id } }) },
  target,
  host,
  port,
  expiresAt,
})

/**
 * The tokens a bridge issued, kept as single-use keys (`used`), which every process serving the app shares: `issue`
 * mints a random token for a grant, which `take` gives back once, on any process, before its `openBy`, and never again.
 */
export const bridgeTokens = ({ now = Date.now }: { now?: () => number } = {}) => ({
  issue: async (used: SingleUse, grant: BridgeGrant) => {
    const token = randomBytes(32).toString('base64url')
    const openBy = now() + openWithinMs
    await used.keep(keyOf(token), kept(grant), openBy)
    return { token, openBy }
  },
  // The value is the grant `issue` kept: nothing else writes under a bridge token's key.
  take: async (used: SingleUse, token: string) => (await used.take(keyOf(token))) as BridgeGrant | undefined,
})

export type BridgeTokens = ReturnType<typeof bridgeTokens>
