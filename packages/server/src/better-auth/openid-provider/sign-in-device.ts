import { signInRoute } from '@protobase/schema'
import { symmetricDecrypt } from 'better-auth/crypto'
import * as z from 'zod'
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
  ROLE_NOT_HELD: 'You do not hold this role in the app.',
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
    if (code === 'INVALID_TWO_FACTOR_COOKIE' || code === 'OTP_HAS_EXPIRED' || code === 'ROLE_ALREADY_CHOSEN') throw new DeviceSignInError('CHALLENGE_EXPIRED')
    if (code === 'DEVICE_SIGNED_OUT' || code === 'SIGN_IN_METHOD_FORBIDDEN' || code === 'INVALID_CODE' || code === 'ROLE_NOT_HELD') throw new DeviceSignInError(code)
    throw new DeviceSignInError('SIGN_IN_FAILED')
  }
  return response
}

// Bind the sealed cookie to its purpose and all the server's connection identifiers before sending it anywhere.
const binding = ({ audience, provider, userId, sessionId, connectionId }: Connection) =>
  JSON.stringify(['device-sign-in', audience, provider, userId, sessionId, connectionId])

type Step = { kind: 'second-step'; methods: Method[] } | { kind: 'choose-role' }
type Challenge = Step & { binding: string; cookie: string; expires: number }

const seal = async (auth: AdminAuth, options: Connection, cookie: string, step: Step) => {
  const pending: Challenge = { ...step, binding: binding(options), cookie, expires: Date.now() + secondStepSeconds * 1000 }
  return sealToken(await auth.secretKey(), JSON.stringify(pending))
}

const pendingCookie = async (auth: AdminAuth, options: Connection, challenge: string, kind: Step['kind'], method?: Method) => {
  const key = await auth.secretKey()
  const plain = await readable(() => symmetricDecrypt({ key, data: challenge }))
  const pending = plain && JSON.parse(plain) as Challenge
  if (!pending || pending.kind !== kind || pending.binding !== binding(options) || pending.expires <= Date.now()) throw new DeviceSignInError('CHALLENGE_EXPIRED')
  if (pending.kind === 'second-step' && (!method || !pending.methods.includes(method))) throw new DeviceSignInError('UNSUPPORTED_METHOD')
  return pending.cookie
}

const keepRole = async (origin: string, cookie: string, role: string) => {
  await request(origin, '/role/switch', { role, initial: true }, cookie)
  return { status: 'signed-in' } as const
}

const currentRole = z.object({ active: z.string().nullable(), roles: z.array(z.object({ name: z.string(), label: z.string() })) })

// Keep the app's session cookie private, including while the person chooses a role.
const finish = async (auth: AdminAuth, options: Connection, response: Response) => {
  const origin = options.audience
  const cookie = cookieOf(response, origin, 'session_token')
  const methods = await request(origin, '/account/sign-in-methods', undefined, cookie)
  const { missing } = await methods.json() as { missing: string[] }
  if (missing.length) return { status: 'setup', url: origin + signInRoute } as const

  const current = await request(origin, '/role/current', undefined, cookie)
  const { active, roles } = currentRole.parse(await current.json())
  if (!active || !roles.length) throw new DeviceSignInError('ROLE_NOT_HELD')
  if (roles.length === 1) return keepRole(origin, cookie, active)
  const challenge = await seal(auth, options, cookie, { kind: 'choose-role' })
  return { status: 'choose-role' as const, roles, active, challenge }
}

/** Start a device sign-in. Keep the sealed challenge on the provider server for this connection only. */
export const signInDevice = async (auth: AdminAuth, options: Connection) => {
  const { audience: origin, provider } = options
  const token = await issueDeviceToken(auth, options, 'sign-in')
  const response = await request(origin, '/sign-in/social', { provider, idToken: { token } })
  const { twoFactorRedirect, twoFactorMethods } = await response.json() as { twoFactorRedirect?: boolean; twoFactorMethods?: string[] }
  if (!twoFactorRedirect) return finish(auth, options, response)
  const cookie = cookieOf(response, origin, twoFactorCookie)
  const methods = twoFactorMethods?.filter((name): name is Method => name === 'otp' || name === 'totp')
  if (!methods?.length) throw new DeviceSignInError('UNSUPPORTED_METHOD')
  const challenge = await seal(auth, options, cookie, { kind: 'second-step', methods })
  return { status: 'second-step' as const, methods, challenge }
}

/** Ask the app to send its own second-step code for the pending sign-in. */
export const sendDeviceCode = async (auth: AdminAuth, options: Connection, challenge: string) => {
  const cookie = await pendingCookie(auth, options, challenge, 'second-step', 'otp')
  await request(options.audience, '/two-factor/send-otp', {}, cookie)
}

/** Check the code at the app, then ask for a role if the person holds several there. */
export const verifyDeviceCode = async (auth: AdminAuth, options: Connection, challenge: string, method: Method, code: string) => {
  const cookie = await pendingCookie(auth, options, challenge, 'second-step', method)
  const path = method === 'otp' ? '/two-factor/verify-otp' : '/two-factor/verify-totp'
  return finish(auth, options, await request(options.audience, path, { code }, cookie))
}

/** Finish sign-in with the role chosen on the provider's signed-in page. The app checks it is still held. */
export const chooseDeviceRole = async (auth: AdminAuth, options: Connection, challenge: string, role: string) => {
  const cookie = await pendingCookie(auth, options, challenge, 'choose-role')
  return keepRole(options.audience, cookie, role)
}
