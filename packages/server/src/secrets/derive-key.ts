const encoder = new TextEncoder()

/**
 * A 256-bit key derived from `secret` by HKDF-SHA-256 for one `purpose`, so nothing made with it passes for another use
 * of the same secret. What a key signed or sealed stops working when its purpose's text changes. Web Crypto only, as all
 * of these helpers: the server also runs where there is no Node API.
 */
export const deriveKey = async (secret: string, purpose: string) => {
  const material = await crypto.subtle.importKey('raw', encoder.encode(secret), 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: encoder.encode(purpose) }, material, 256))
}
