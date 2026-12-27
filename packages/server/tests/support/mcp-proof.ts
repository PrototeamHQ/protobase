import { base64url, importJWK, SignJWT } from 'jose'

// A DPoP proof (RFC 9449) for `htu`, and for an access token when given. The provider keeps each proof's hash, so the
// key is fixed and Ed25519, whose signatures, unlike ECDSA's, are the same in the recording and every replay.
export const dpopJwk = { kty: 'OKP', crv: 'Ed25519', x: 'zENySdtsCGMof7cw-f0U5aL39dT5cLxNWVb9ndTN1cU' }
const dpopKey = await importJWK({ ...dpopJwk, d: 'h8lLaHGzX6-_iGD2Ve8SYxhm2jhcr1wPpq5RC-bmzQ0' }, 'EdDSA')
let proofs = 0
export const dpopProof = async (htu: string, accessToken?: string) => {
  const ath = accessToken && base64url.encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(accessToken))))
  return new SignJWT({ htm: 'POST', htu, jti: `proof-${++proofs}`, ...(ath && { ath }) }).setProtectedHeader({ alg: 'EdDSA', typ: 'dpop+jwt', jwk: dpopJwk }).setIssuedAt().sign(dpopKey)
}
