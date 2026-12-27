import { signInRoute } from '@protobase/schema'
import { symmetricDecrypt } from 'better-auth/crypto'
import { authBasePath } from '../auth-base-path'
import { readable, sealToken } from '../connections/sealed-revocation'
import { cookiePrefixOf } from '../cookie-prefix'
import type { AdminAuth } from '../create-auth'
import { secondStepSeconds, twoFactorCookie } from '../second-step-notes'
import { issueDeviceToken, type DeviceTokenOptions } from './device-tokens'

type Method = 'totp' | 'otp'
type Connection = DeviceTokenOptions & { provider: string }

const problems = {
  DEVICE_SIGNED_OUT: 'This device was signed out. Connect a new device.',
  SIGN_IN_METHOD_FORBIDDEN: 'This app does not allow sign-in through the provider.',
  INVALID_CODE: 'The code is incorrect.',
  CHALLENGE_EXPIRED: 'Start device sign-in again.',
  UNSUPPORTED_METHOD: 'The app did not offer this method.',
  SIGN_IN_FAILED: 'The app refused device sign-in.',
}

/** A refusal the provider can display on the signed-in connection page. */
export class DeviceSignInError extends Error {
  constructor(readonly code: keyof typeof problems) {
    super(problems[code])
  }
}

const cookieOf = (response: Response, origin: string, name: string) => {
  const prefix = `${cookiePrefixOf(origin)}.${name}=`
  const cookie = response.headers.getSetCookie().find((line) => line.startsWith(prefix))?.split(';')[0]
  if (!cookie || cookie === prefix) throw new DeviceSignInError('SIGN_IN_FAILED')
  return cookie
}

// Neither a sign-in token nor a pending challenge may follow a redirect to another app.
const request = async (origin: string, path: string, body?: object, cookie?: string) => {
  const response = await fetch(origin + authBasePath + path, {
    method: body ? 'POST' : 'GET', redirect: 'manual', signal: AbortSignal.timeout(10_000),
    headers: { origin, ...(cookie && { cookie }), ...(body && { 'content-type': 'application/json' }) },
    ...(body && { body: JSON.stringify(body) }),
  })
  if (response.status !== 200) {
    const { code } = await response.json().catch(() => ({})) as { code?: string }
    if (code === 'INVALID_TWO_FACTOR_COOKIE' || code === 'OTP_HAS_EXPIRED') throw new DeviceSignInError('CHALLENGE_EXPIRED')
    if (code === 'DEVICE_SIGNED_OUT' || code === 'SIGN_IN_METHOD_FORBIDDEN' || code === 'INVALID_CODE') throw new DeviceSignInError(code)
    throw new DeviceSignInError('SIGN_IN_FAILED')
  }
  return response
}

// Use the session cookie only to check setup. Neither the cookie nor the response body leaves this helper.
const finish = async (origin: string, response: Response) => {
  const methods = await request(origin, '/account/sign-in-methods', undefined, cookieOf(response, origin, 'session_token'))
  const { missing } = await methods.json() as { missing: string[] }
  return missing.length ? { status: 'setup', url: origin + signInRoute } as const : { status: 'signed-in' } as const
}

// Bind the sealed cookie to its purpose and all the server's connection identifiers before sending it anywhere.
const binding = ({ audience, provider, userId, sessionId, connectionId }: Connection) =>
  JSON.stringify(['device-sign-in', audience, provider, userId, sessionId, connectionId])

type Challenge = { binding: string; methods: Method[]; cookie: string; expires: number }

/** Start a device sign-in. Keep the sealed challenge on the provider server for this connection only. */
export const signInDevice = async (auth: AdminAuth, options: Connection) => {
  const { audience: origin, provider } = options
  const token = await issueDeviceToken(auth, options, 'sign-in')
  const response = await request(origin, '/sign-in/social', { provider, idToken: { token } })
  const { twoFactorRedirect, twoFactorMethods } = await response.json() as { twoFactorRedirect?: boolean; twoFactorMethods?: string[] }
  if (!twoFactorRedirect) return finish(origin, response)
  const cookie = cookieOf(response, origin, twoFactorCookie)
  const methods = twoFactorMethods?.filter((name): name is Method => name === 'otp' || name === 'totp')
  if (!methods?.length) throw new DeviceSignInError('UNSUPPORTED_METHOD')
  const pending: Challenge = { binding: binding(options), methods, cookie, expires: Date.now() + secondStepSeconds * 1000 }
  const challenge = await sealToken(await auth.secretKey(), JSON.stringify(pending))
  return { status: 'second-step' as const, methods, challenge }
}

const pendingCookie = async (auth: AdminAuth, options: Connection, challenge: string, method: Method) => {
  const key = await auth.secretKey()
  const plain = await readable(() => symmetricDecrypt({ key, data: challenge }))
  const pending = plain && JSON.parse(plain) as Challenge
  if (!pending || pending.binding !== binding(options) || pending.expires <= Date.now()) throw new DeviceSignInError('CHALLENGE_EXPIRED')
  if (!pending.methods.includes(method)) throw new DeviceSignInError('UNSUPPORTED_METHOD')
  return pending.cookie
}

/** Ask the app to send its own second-step code for the pending sign-in. */
export const sendDeviceCode = async (auth: AdminAuth, options: Connection, challenge: string) => {
  const cookie = await pendingCookie(auth, options, challenge, 'otp')
  await request(options.audience, '/two-factor/send-otp', {}, cookie)
}

/** Finish a pending sign-in on the provider's signed-in page, using the app's own code check. */
export const verifyDeviceCode = async (auth: AdminAuth, options: Connection, challenge: string, method: Method, code: string) => {
  const cookie = await pendingCookie(auth, options, challenge, method)
  const path = method === 'otp' ? '/two-factor/verify-otp' : '/two-factor/verify-totp'
  return finish(options.audience, await request(options.audience, path, { code }, cookie))
}
