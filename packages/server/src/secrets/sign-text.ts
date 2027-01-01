import { toBase64Url } from '@protobase/schema/internal'
import { deriveKey } from './derive-key'

/** The key that signs texts for one `purpose`, derived from `secret` by `deriveKey`; keep it where many are signed. */
export const signingKey = async (secret: string, purpose: string) =>
  crypto.subtle.importKey('raw', await deriveKey(secret, purpose), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])

/** The HMAC-SHA256 of `text` under a `signingKey`, in base64url. Check one with `sameSecret`. */
export const signText = async (key: CryptoKey, text: string) =>
  toBase64Url(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text))))
