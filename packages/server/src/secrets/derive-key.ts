import { hkdfSync } from 'node:crypto'

/**
 * A 256-bit key derived from `secret` by HKDF-SHA-256 for one `purpose`, so nothing made with it passes for another use
 * of the same secret. What a key signed or sealed stops working when its purpose's text changes.
 */
export const deriveKey = (secret: string, purpose: string) => Buffer.from(hkdfSync('sha256', secret, new Uint8Array(0), purpose, 32))
