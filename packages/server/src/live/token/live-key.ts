import { deriveKey } from '../../secrets/derive-key'

/** What the live token key is derived for, so the same secret signs relay tickets and seals live tokens apart. */
const info = 'protobase live token'

/** The 256-bit key live tokens are sealed with: HKDF-SHA-256 of the relay's ticket key, which the relay holds too. */
export const liveTokenKey = async (ticketKey: string) => new Uint8Array(deriveKey(ticketKey, info))
