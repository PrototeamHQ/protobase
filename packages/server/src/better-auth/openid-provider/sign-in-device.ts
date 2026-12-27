import { signInRoute } from '@protobase/schema'
import { authBasePath } from '../auth-base-path'
import { cookiePrefixOf } from '../cookie-prefix'
import type { AdminAuth } from '../create-auth'
import { twoFactorCookie } from '../second-step-notes'
import { issueDeviceToken, type DeviceTokenOptions } from './device-tokens'

type Method = 'totp' | 'otp'

const cookieOf = (response: Response, origin: string, name: string) => {
  const prefix = `${cookiePrefixOf(origin)}.${name}=`
  const cookie = response.headers.getSetCookie().find((line) => line.startsWith(prefix))?.split(';')[0]
  if (!cookie || cookie === prefix) throw new Error('The app did not return the expected sign-in cookie')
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
    if (code === 'DEVICE_SIGNED_OUT') throw new Error('This device was signed out. Connect a new device.')
    if (code === 'SIGN_IN_METHOD_FORBIDDEN') throw new Error('This app does not allow sign-in through the provider.')
    if (code === 'INVALID_CODE') throw new Error('The code is incorrect.')
    throw new Error(`The app refused device sign-in (HTTP ${response.status})`)
  }
  return response
}

// Use the session cookie only to check setup. Neither the cookie nor the response body leaves this helper.
const finish = async (origin: string, response: Response) => {
  const methods = await request(origin, '/account/sign-in-methods', undefined, cookieOf(response, origin, 'session_token'))
  const { missing } = await methods.json() as { missing: string[] }
  return missing.length ? { status: 'setup', url: origin + signInRoute } as const : { status: 'signed-in' } as const
}

/**
 * Start the app's normal device sign-in from provider server code. Keep a pending result only on the server for this
 * connection, for up to ten minutes. Offer its methods on the person's signed-in page, then call verify there.
 */
export const signInDevice = async (auth: AdminAuth, options: DeviceTokenOptions & { provider: string }) => {
  const { audience: origin, provider } = options
  const token = await issueDeviceToken(auth, options, 'sign-in')
  const response = await request(origin, '/sign-in/social', { provider, idToken: { token } })
  const { twoFactorRedirect, twoFactorMethods } = await response.json() as { twoFactorRedirect?: boolean; twoFactorMethods?: string[] }
  if (!twoFactorRedirect) return finish(origin, response)
  const challenge = cookieOf(response, origin, twoFactorCookie)
  const methods = twoFactorMethods?.filter((name): name is Method => name === 'otp' || name === 'totp')
  if (!methods?.length) throw new Error('The app requires an unsupported second step')
  return {
    status: 'second-step' as const,
    methods,
    ...(methods.includes('otp') && { sendEmailCode: async () => { await request(origin, '/two-factor/send-otp', {}, challenge) } }),
    verify: async (method: Method, code: string) => {
      if (!methods.includes(method)) throw new Error('The app did not offer this method')
      const path = method === 'otp' ? '/two-factor/verify-otp' : '/two-factor/verify-totp'
      return finish(origin, await request(origin, path, { code }, challenge))
    },
  }
}
