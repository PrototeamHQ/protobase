import { importPKCS8, importSPKI, jwtVerify, SignJWT } from 'jose'
import type { ConsentState } from './consent-store'

// A consent provider's answer for one person, as a short-lived token signed with its Ed25519 key: the app that asked
// verifies it with the provider's public key and keeps it for the session alone, never in a table of its own.

const algorithm = 'EdDSA'
const audience = 'protobase-consent'

/** How long a provider's answer holds: a person's withdrawal reaches every app within it. */
export const consentTokenSeconds = 10 * 60

/** The provider's answer for the person `email`, signed with its PKCS #8 PEM key; `null` for a person without a choice. */
export const signConsentToken = async (signingKey: string, email: string, state: ConsentState | undefined, now = new Date()) =>
  new SignJWT({ consent: state ? { id: state.id, analytics: state.analytics, recordedAt: state.recordedAt } : null })
    .setProtectedHeader({ alg: algorithm })
    .setSubject(email.toLowerCase())
    .setAudience(audience)
    .setIssuedAt(Math.floor(now.getTime() / 1000))
    .setExpirationTime(Math.floor(now.getTime() / 1000) + consentTokenSeconds)
    .sign(await importPKCS8(signingKey, algorithm))

/**
 * The choice a provider's token holds for `email`, and when it stops holding, verified with the provider's SPKI PEM
 * public key; throws for a token of another person, signed otherwise, or expired.
 */
export const verifyConsentToken = async (publicKey: string, token: string, email: string, now = new Date()) => {
  const { payload } = await jwtVerify(token, await importSPKI(publicKey, algorithm), { audience, subject: email.toLowerCase(), currentDate: now })
  const consent = (payload as { consent?: ConsentState | null }).consent
  return { state: consent ?? undefined, expiresAt: payload.exp! * 1000 }
}
