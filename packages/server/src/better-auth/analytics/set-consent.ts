import type { AdminAuth } from '../create-auth'

/**
 * A user's consent to analytics as the deployment records it: `given` or withdrawn, where (`source`, such as
 * `example.com sign-up, cookie banner v3`), and when, default now.
 */
export type AnalyticsConsent = { email: string; given: boolean; source: string; at?: Date }

/**
 * Records the user's consent to analytics, which their next session reads: session recording starts only for a user
 * who gave it (`auth.analytics`). Host side only, for the deployment's own sign-up or consent flow, an import, or
 * `protobase users consent`: no route lets a user set it. Refuses while `auth.analytics` is off, an empty source,
 * and an address no user has.
 */
export const setAnalyticsConsent = async (auth: AdminAuth, consent: AnalyticsConsent) => {
  if (!auth.analytics) throw new Error('Analytics is off: set auth.analytics in the config to record consent')
  const source = consent.source.trim()
  if (!source) throw new Error('Say where the consent was given, such as "example.com sign-up, cookie banner v3"')
  const { internalAdapter } = await auth.$context
  const found = await internalAdapter.findUserByEmail(consent.email.toLowerCase())
  if (!found) throw new Error(`No user with email ${consent.email}`)
  const at = consent.at ?? new Date()
  await internalAdapter.updateUser(found.user.id, { analyticsConsent: consent.given, analyticsConsentAt: at, analyticsConsentSource: source })
  return { email: found.user.email, given: consent.given, at: at.toISOString(), source }
}
