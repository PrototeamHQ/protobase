import { authorizeRoute } from '@protobase/schema'
import * as z from 'zod'
import { authBasePath } from '../auth-base-path'
import type { AdminAuth } from '../create-auth'
import { issueDeviceToken, type DeviceTokenOptions } from './device-tokens'
import { DeviceSignInError, isProblem } from './device-sign-in-error'

const signInAnswer = z.union([z.object({ signedIn: z.literal(true) }), z.object({ url: z.url() })])

/**
 * Signs a device in at the app `audience`. Where the app needs the person first, it answers the link to its own page,
 * which the provider passes on to them; once they authorized the device there, signing it in again goes through.
 */
export const signInDevice = async (auth: AdminAuth, options: DeviceTokenOptions & { provider: string }) => {
  const { audience: origin, provider } = options
  const token = await issueDeviceToken(auth, options, 'sign-in')
  // The token may not follow a redirect to another app.
  const response = await fetch(`${origin}${authBasePath}/sign-in/social`, {
    method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10_000),
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ provider, idToken: { token }, deviceLink: true }),
  })
  const body: unknown = await response.json().catch(() => undefined)
  if (response.status !== 200) {
    const { code } = (body ?? {}) as { code?: unknown }
    throw new DeviceSignInError(isProblem(code) ? code : 'SIGN_IN_FAILED')
  }
  const answer = signInAnswer.safeParse(body)
  if (!answer.success) throw new DeviceSignInError('SIGN_IN_FAILED')
  if ('signedIn' in answer.data) return { status: 'signed-in' } as const
  // The person opens the app's own page or nothing.
  const { url } = answer.data
  if (!url.startsWith(`${origin}${authorizeRoute}#`)) throw new DeviceSignInError('SIGN_IN_FAILED')
  return { status: 'authorize', url } as const
}
