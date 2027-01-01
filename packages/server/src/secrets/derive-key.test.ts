import { expect, it } from 'vitest'
import { deriveKey } from './derive-key'

// What Web Crypto's HKDF derives, as the relay does for live tokens.
const webCryptoKey = async (secret: string, purpose: string) => {
  const encoder = new TextEncoder()
  const material = await crypto.subtle.importKey('raw', encoder.encode(secret), 'HKDF', false, ['deriveBits'])
  return Buffer.from(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: encoder.encode(purpose) }, material, 256))
}

it('derives the key Web Crypto does, another for each purpose', async () => {
  expect(deriveKey('secret', 'protobase live token')).toEqual(await webCryptoKey('secret', 'protobase live token'))
  expect(deriveKey('secret', 'one')).not.toEqual(deriveKey('secret', 'other'))
})
