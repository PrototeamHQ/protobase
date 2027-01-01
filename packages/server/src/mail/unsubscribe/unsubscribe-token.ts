import { fromBase64Url, toBase64Url } from '@protobase/schema/internal'
import { deriveKey } from '../../secrets/derive-key'
import { sameSecret } from '../../secrets/same-secret'
import { signText } from '../../secrets/sign-text'

/** What an unsubscribe token names: the recipient, lower-cased, and the topic they unsubscribe from. */
export type UnsubscribeTarget = { recipient: string; topic: string }

/** The key that signs unsubscribe tokens, derived from the app's secret by HKDF, so no other use of the secret signs one. */
export const unsubscribeKey = (secret: string) => deriveKey(secret, 'protobase mail unsubscribe')

/** A token for `target`: its recipient and topic, then an HMAC-SHA256 of them, both base64url, joined by a dot. */
export const signUnsubscribeToken = async (key: Uint8Array<ArrayBuffer>, { recipient, topic }: UnsubscribeTarget) => {
  const payload = toBase64Url(new TextEncoder().encode(JSON.stringify([recipient.toLowerCase(), topic])))
  return `${payload}.${await signText(key, payload)}`
}

/** What `token` names, or `undefined` when it is not one `key` signed, such as a changed recipient, topic or signature. */
export const readUnsubscribeToken = async (key: Uint8Array<ArrayBuffer>, token: string): Promise<UnsubscribeTarget | undefined> => {
  const [payload, signed, extra] = token.split('.')
  if (!payload || !signed || extra !== undefined) return
  if (!sameSecret(signed, await signText(key, payload))) return
  const target: unknown = JSON.parse(new TextDecoder().decode(fromBase64Url(payload)))
  if (!Array.isArray(target) || target.length !== 2 || typeof target[0] !== 'string' || typeof target[1] !== 'string') return
  return { recipient: target[0], topic: target[1] }
}
