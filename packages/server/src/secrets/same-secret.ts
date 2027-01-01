const encoder = new TextEncoder()

// A key of this process alone, made at the first compare, as some runtimes draw no randomness while a module loads.
let blindingKey: Promise<CryptoKey> | undefined

// One that could not be made is forgotten, so the next compare makes it again.
const makeKey = () =>
  crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, false, ['sign']).catch((error: unknown) => {
    blindingKey = undefined
    throw error
  })

const blinded = async (bytes: Uint8Array<ArrayBuffer>) => {
  const key = await (blindingKey ??= makeKey())
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, bytes))
}

/**
 * Whether two secrets or signatures are the same bytes, as a double HMAC compare: what is compared are their HMACs under
 * a random key nobody knows, always 32 bytes. That compare is not constant time: it stops at the first byte that differs.
 * The random key is what protects the secrets, as where two HMACs differ tells nothing of the bytes they were made from.
 * Web Crypto alone has no constant time compare, and some Node releases' HMAC verify is a plain memcmp, so signatures
 * are compared this way too.
 */
export const sameBytes = async (given: Uint8Array<ArrayBuffer>, expected: Uint8Array<ArrayBuffer>) => {
  const [one, other] = await Promise.all([blinded(given), blinded(expected)])
  return one.every((byte, index) => byte === other[index])
}

/**
 * Whether `given` is `secret`, such as a token, a code's hash or a signature as text, compared as `sameBytes` does; never
 * when either is missing. Await it: the promise itself is truthy.
 */
export const sameSecret = async (given: string | undefined, secret: string | undefined) =>
  given !== undefined && secret !== undefined && (await sameBytes(encoder.encode(given), encoder.encode(secret)))
