import * as z from 'zod'
import { authBasePath } from '../auth-base-path'
import { backchannelLogoutEvent, backchannelLogoutPath, logoutTokenSeconds } from '../logout-token'
import { defineJob } from '../../jobs/define-job'

/** The job that delivers one logout token to one origin. */
export const logoutDeliveryJobName = 'protobase.backchannel-logout'

/** What a delivery carries: the origin, and the subject and `sid` its ID tokens named. */
export const logoutDelivery = z.object({ audience: z.string(), sub: z.string(), sid: z.string() })
export type LogoutDelivery = z.infer<typeof logoutDelivery>

/** Signs a logout token's claims with the app's keys, with the header `typ` `logout+jwt`. */
export type SignLogoutToken = (claims: Record<string, unknown>) => Promise<string>

// The tries: within the first hour a minute after the first failure, doubling, then every hour, for seven days in all,
// the longest a session lives at an app that has not been used since; a session in use is signed out at its next try.
const firstRetry = '1 minute'
const lastRetry = '1 hour'
const deliveryAttempts = 7 + 7 * 24

/** The claims of a logout token for `delivery`, issued at `now`, in seconds, with a `jti` of its own. */
export const logoutClaims = ({ audience, sub, sid }: LogoutDelivery, now: number) => ({
  aud: audience,
  sub,
  sid,
  events: { [backchannelLogoutEvent]: {} },
  iat: now,
  exp: now + logoutTokenSeconds,
  jti: crypto.randomUUID(),
})

/** Where an origin takes logout tokens: the same path at every Protobase app. */
export const logoutUrl = (audience: string) => `${audience}${authBasePath}${backchannelLogoutPath}`

/**
 * Posts a fresh logout token for `delivery` to its origin, as the form field `logout_token`, and fails unless the
 * origin answers `200`, so the job tries again. A redirect is no answer: the token goes to the origin alone.
 */
export const deliverLogout = async (delivery: LogoutDelivery, sign: SignLogoutToken, signal: AbortSignal, send: typeof fetch = fetch) => {
  const token = await sign(logoutClaims(delivery, Math.floor(Date.now() / 1000)))
  const answer = await send(logoutUrl(delivery.audience), {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ logout_token: token }),
    redirect: 'manual',
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
  })
  if (answer.status !== 200) throw new Error(`${logoutUrl(delivery.audience)} answered ${answer.status} to a logout token`)
}

/** The job that delivers each logout the session deletion trigger enqueues, signing with `sign`. */
export const logoutDeliveryJob = (sign: SignLogoutToken) =>
  defineJob({
    name: logoutDeliveryJobName,
    payload: logoutDelivery,
    maxAttempts: deliveryAttempts,
    retryDelay: firstRetry,
    maxRetryDelay: lastRetry,
    run: (delivery, { signal }) => deliverLogout(delivery, sign, signal),
  })
