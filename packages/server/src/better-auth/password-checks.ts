import type { BetterAuthPlugin } from 'better-auth'
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api'
import type { Limiter } from '../limits/limiter'

/** Current-password checks one account gets per window, whatever address they come from. */
export const passwordChecksPerWindow = 5
export const passwordCheckWindowSeconds = 60

// Every endpoint that checks the signed-in account's current password, with the body field that holds it.
const checkedFields: Record<string, 'password' | 'currentPassword'> = {
  '/change-password': 'currentPassword',
  '/verify-password': 'password',
  '/delete-user': 'password',
  '/two-factor/enable': 'password',
  '/two-factor/disable': 'password',
  '/two-factor/get-totp-uri': 'password',
  '/two-factor/generate-backup-codes': 'password',
  '/account/confirm-password': 'password',
}

/**
 * Limits the current-password checks behind a session to `passwordChecksPerWindow` an account a minute, on top of
 * Better Auth's limit per client address, so a stolen session cannot guess the password from many addresses. Every
 * check counts, a right one too, and is counted before the password is compared, so requests sent at once cannot pass
 * the limit together. A refused check answers `429 TOO_MANY_PASSWORD_CHECKS`, with `X-Retry-After` in seconds. A
 * request without a session is left to the endpoint, which refuses it. The count is the account's takes of `limiter`,
 * which every process serving the app shares.
 */
export const passwordChecksPlugin = (limiter: Limiter) =>
  ({
    id: 'protobase-password-checks',
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path !== undefined && Object.hasOwn(checkedFields, ctx.path),
          handler: createAuthMiddleware(async (ctx) => {
            const password = (ctx.body as Record<string, unknown> | undefined)?.[checkedFields[ctx.path!]!]
            if (typeof password !== 'string' || password === '') return
            const session = await getSessionFromCtx(ctx)
            if (!session) return
            const wait = await limiter.take(`password-checks|${session.user.id}`, { window: passwordCheckWindowSeconds, max: passwordChecksPerWindow })
            if (wait === 0) return
            throw new APIError('TOO_MANY_REQUESTS', { code: 'TOO_MANY_PASSWORD_CHECKS', message: 'Too many password attempts. Try again in a minute.' }, { 'X-Retry-After': String(wait) })
          }),
        },
      ],
    },
  }) satisfies BetterAuthPlugin
