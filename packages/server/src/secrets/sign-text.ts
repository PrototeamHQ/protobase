import { toBase64Url } from '@protobase/schema/internal'

/** The HMAC-SHA256 of `text` under `key`, such as one of `deriveKey`, in base64url. Check one with `sameSecret`. */
export const signText = async (key: Uint8Array<ArrayBuffer>, text: string) => {
  const hmac = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return toBase64Url(new Uint8Array(await crypto.subtle.sign('HMAC', hmac, new TextEncoder().encode(text))))
}
