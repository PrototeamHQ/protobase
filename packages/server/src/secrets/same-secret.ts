import { createHash, timingSafeEqual } from 'node:crypto'

const digest = (text: string) => createHash('sha256').update(text).digest()

/**
 * Whether `given` is `secret`, such as a token, a code's hash or a signature as text; never when either is missing.
 * Compared as digests, so neither the time taken nor a length difference tells anything about the secret.
 */
export const sameSecret = (given: string | undefined, secret: string | undefined) =>
  given !== undefined && secret !== undefined && timingSafeEqual(digest(given), digest(secret))

/**
 * Whether two signatures are the same bytes, compared in constant time: some Node releases' Web Crypto HMAC verify
 * compares with a plain memcmp. A signature's length is public, so one of another length is refused before the compare.
 */
export const sameBytes = (given: Uint8Array, expected: Uint8Array) => given.length === expected.length && timingSafeEqual(given, expected)
