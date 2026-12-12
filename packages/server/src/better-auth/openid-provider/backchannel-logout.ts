import type { AuthContext, BetterAuthPlugin } from 'better-auth'
import { currentJobs } from '../../jobs/current'
import { storeSqlOf } from '../store/store-sql'
import { logoutDeliveryJobName, type LogoutDelivery } from './logout-delivery'
import { sessionSid } from './session-ids'
import { audiencesOf } from './session-audiences'

/** The logouts the end of the provider's session `session` owes, one per origin it got ID tokens for; none once it expired. */
export const logoutsOf = async (context: Pick<AuthContext, 'options'>, session: { id: string; expiresAt: Date }, now = new Date()): Promise<LogoutDelivery[]> => {
  if (session.expiresAt <= now) return []
  const audiences = await audiencesOf(context, session.id)
  return Promise.all(audiences.map(async ({ audience, subject }) => ({ audience, sub: subject, sid: await sessionSid(audience, session.id) })))
}

/**
 * OpenID Connect Back-Channel Logout to the origins the token exchange issued ID tokens for: when a session of the
 * provider that has not expired ends, by signing out, a revocation, a password change, a ban or the person's deletion,
 * one delivery job per origin it got ID tokens for is enqueued before the session goes (`logoutDeliveryJob`), so a
 * failure to enqueue keeps the session rather than losing its logouts. A session that expired, as from disuse, owes
 * none: it is no device lost.
 */
export const backchannelLogoutPlugin = () =>
  ({
    id: 'protobase-openid-backchannel-logout',
    init: (context) => ({
      options: {
        databaseHooks: {
          session: {
            delete: {
              before: async (session) => {
                const logouts = await logoutsOf(context, session)
                if (logouts.length === 0) return
                const job = currentJobs().definition(logoutDeliveryJobName)
                if (!job) throw new Error(`The job ${logoutDeliveryJobName} is not among the app's jobs, so the sessions' logouts cannot be sent`)
                await job.enqueueMany(storeSqlOf(context).db, logouts.map((payload) => ({ payload })))
              },
            },
          },
        },
      },
    }),
  }) satisfies BetterAuthPlugin
