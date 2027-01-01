const encoder = new TextEncoder()

// A key of this process alone, made at the first compare, as some runtimes draw no randomness while a module loads.
let blindingKey: Promise<CryptoKey> | undefined

const blinded = async (bytes: Uint8Array<ArrayBuffer>) => {
  const key = await (blindingKey ??= crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, false, ['sign']))
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, bytes))
}

/**
 * Whether two secrets or signatures are the same bytes, as a double HMAC compare: what is compared are their HMACs under
 * a random key nobody knows, always 32 bytes. However long comparing those takes, it tells nothing of the bytes
 * themselves, which a sender cannot choose to match a guess. Web Crypto alone has no constant time compare, and some Node
 * releases' HMAC verify is a plain memcmp, so signatures are compared this way too.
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
