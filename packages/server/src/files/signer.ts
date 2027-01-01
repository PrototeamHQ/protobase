import { createHmac } from 'node:crypto'
import { deriveKey } from '../secrets/derive-key'
import { sameBytes } from '../secrets/same-secret'

/** HMAC-SHA256 signatures over JSON values, under a key derived from the files secret by HKDF; one purpose never verifies as another. */
export type Signer = {
  sign(purpose: string, parts: unknown[]): Promise<string>
  verify(purpose: string, parts: unknown[], signature: string): Promise<boolean>
}

export const createSigner = (secret: string): Signer => {
  const key = deriveKey(secret, 'protobase files')
  const signature = (purpose: string, parts: unknown[]) => createHmac('sha256', key).update(JSON.stringify([purpose, ...parts])).digest()
  return {
    sign: async (purpose, parts) => signature(purpose, parts).toString('base64url'),
    verify: async (purpose, parts, given) => /^[A-Za-z0-9_-]{43}$/.test(given) && sameBytes(Buffer.from(given, 'base64url'), signature(purpose, parts)),
  }
}
