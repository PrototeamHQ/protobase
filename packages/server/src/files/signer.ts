import { deriveKey } from '../secrets/derive-key'
import { sameSecret } from '../secrets/same-secret'
import { signText } from '../secrets/sign-text'

/** HMAC-SHA256 signatures over JSON values, under a key derived from the files secret by HKDF; one purpose never verifies as another. */
export type Signer = {
  sign(purpose: string, parts: unknown[]): Promise<string>
  verify(purpose: string, parts: unknown[], signature: string): Promise<boolean>
}

export const createSigner = (secret: string): Signer => {
  const key = deriveKey(secret, 'protobase files')
  const sign: Signer['sign'] = async (purpose, parts) => signText(await key, JSON.stringify([purpose, ...parts]))
  return { sign, verify: async (purpose, parts, signature) => sameSecret(signature, await sign(purpose, parts)) }
}
