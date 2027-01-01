const encoder = new TextEncoder()

/**
 * Whether two signatures or secrets are the same bytes. It goes through all of `given` whatever it finds, so the time
 * taken tells how long `given` is and nothing of `expected`. Web Crypto has no such compare, and some Node releases'
 * HMAC verify compares with a plain memcmp.
 */
export const sameBytes = (given: Uint8Array, expected: Uint8Array) => {
  let difference = given.length ^ expected.length
  for (let index = 0; index < given.length; index++) difference |= given[index]! ^ (expected[index] ?? 0)
  return difference === 0
}

/** Whether `given` is `secret`, such as a token, a code's hash or a signature as text, compared as `sameBytes` does; never when either is missing. */
export const sameSecret = (given: string | undefined, secret: string | undefined) =>
  given !== undefined && secret !== undefined && sameBytes(encoder.encode(given), encoder.encode(secret))
