import { randomUUID } from 'node:crypto'
import type { Db } from '@protobase/query'
import type { AdminAuth } from '../better-auth/create-auth'
import { recordConsent } from './consent-store'

/**
 * A user's choice on analytics as the deployment got it elsewhere, such as an import, a support ticket or a sign-up
 * on another site: `given` or withdrawn, where (`source`), and when, default now.
 */
export type UserConsent = { email: string; given: boolean; source: string; at?: Date }

/**
 * Appends the user's choice to the app's consent records, as a choice the banner would have recorded, under a consent
 * id of its own: host side only, for `protobase users consent` and the deployment's own flows. Refuses while the app
 * keeps no records of its own, an empty source, and an address no user has.
 */
export const recordUserConsent = async (auth: AdminAuth, db: Db, consent: UserConsent) => {
  if (!auth.consentRecords) throw new Error('The app keeps no consent records: set auth.consentRecords or auth.analytics in the config')
  const source = consent.source.trim()
  if (!source) throw new Error('Say where the choice was made, such as "example.com sign-up, cookie banner v3"')
  const userId = await auth.userIdOf(consent.email)
  if (userId === undefined) throw new Error(`No user with email ${consent.email}`)
  const at = consent.at ?? new Date()
  const purposes = { accepted: consent.given ? ['analytics'] : [], rejected: consent.given ? [] : ['analytics'] }
  const id = await recordConsent(db, { consentId: `recorded-${randomUUID()}`, acceptType: 'custom', ...purposes, revision: 0, givenAt: at, lastGivenAt: at }, { userId, source })
  return { email: consent.email.toLowerCase(), given: consent.given, at: at.toISOString(), source, id }
}
