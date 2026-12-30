import type * as WebAuthn from '@simplewebauthn/server'

// The WebAuthn library brings a certificate parser of a few hundred files, so it loads with the first passkey someone
// adds or signs in with. In the bundle, Better Auth's passkey plugin gets these in its place (`tsdown.config.ts`).
const library = () => import('@simplewebauthn/server')

export const generateRegistrationOptions: typeof WebAuthn.generateRegistrationOptions = async (...args) => (await library()).generateRegistrationOptions(...args)
export const verifyRegistrationResponse: typeof WebAuthn.verifyRegistrationResponse = async (...args) => (await library()).verifyRegistrationResponse(...args)
export const generateAuthenticationOptions: typeof WebAuthn.generateAuthenticationOptions = async (...args) => (await library()).generateAuthenticationOptions(...args)
export const verifyAuthenticationResponse: typeof WebAuthn.verifyAuthenticationResponse = async (...args) => (await library()).verifyAuthenticationResponse(...args)
