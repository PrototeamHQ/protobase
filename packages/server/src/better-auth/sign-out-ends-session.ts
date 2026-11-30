import type { BetterAuthPlugin } from 'better-auth'
import { createAuthMiddleware } from 'better-auth/api'

/**
 * Deletes the session a sign-out names once more after Better Auth's handler, which only logs a delete the database
 * refuses, such as one whose revocation the role may not write, and answers success with the session still standing.
 * Here the refusal fails the sign-out; a session the handler ended deletes nothing.
 */
export const signOutEndsSessionPlugin = () =>
  ({
    id: 'protobase-sign-out-ends-session',
    hooks: {
      after: [
        {
          matcher: (ctx) => ctx.path === '/sign-out',
          handler: createAuthMiddleware(async (ctx) => {
            const token = await ctx.getSignedCookie(ctx.context.authCookies.sessionToken.name, ctx.context.secret)
            if (!token) return
            await ctx.context.internalAdapter.deleteSession(token)
          }),
        },
      ],
    },
  }) satisfies BetterAuthPlugin
