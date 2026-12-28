import { startAuthentication, WebAuthnError, type PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser'
import { AuthError } from './auth-error'

export type PasskeyRequest = PublicKeyCredentialRequestOptionsJSON

/** Asks the browser for a passkey, and answers what the server checks. */
export const askPasskey = async (options: PasskeyRequest) => {
  const { clientExtensionResults: _, ...response } = await startAuthentication({ optionsJSON: options }).catch((error: unknown) => {
    // Closed, timed out, or no passkey chosen: the browser does not tell these apart.
    throw new AuthError('Auth cancelled', 400, error instanceof WebAuthnError ? error.code : 'AUTH_CANCELLED')
  })
  return response
}
