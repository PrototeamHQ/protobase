import { base64url } from 'jose'

// A plain SHA-256 of the text, so the same input always gets the same value, also after the app's secret changes.
const hashed = async (text: string) => base64url.encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))))

/**
 * The `sid` of the provider's session `sessionId` for the app at `audience`: a hash of both, so it keeps the session's
 * id private and two apps cannot tell they share a session, and stays the same for every token that session gets for
 * that app.
 */
export const sessionSid = (audience: string, sessionId: string) => hashed(`protobase-sid ${audience} ${sessionId}`)

/**
 * The subject of the person with the verified address `email` (`subject: 'address'`): a hash of the address, the same
 * on every client and sign-in, and again for a person who deletes their account and signs up with the same address.
 */
export const addressSubject = (email: string) => hashed(`protobase-address-subject ${email}`)
