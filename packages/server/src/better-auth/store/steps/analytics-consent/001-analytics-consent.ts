import { ddl } from '../../ddl'
import type { Step } from '../step'

/** Each user's consent to analytics: given or not, when, and where it was given, all null while none is recorded. */
export const analyticsConsent: Step = {
  step: 1,
  version: 25,
  name: 'analytics_consent',
  title: "Each user's consent to analytics: given or not, when and where",
  tables: [],
  statements: ({ table, userDdl }) => {
    const user = table('user')
    const u = user.columns
    return userDdl([
      ddl`alter table ${user} add column if not exists ${u.analytics_consent} boolean`,
      ddl`alter table ${user} add column if not exists ${u.analytics_consent_at} timestamptz`,
      ddl`alter table ${user} add column if not exists ${u.analytics_consent_source} text`,
    ])
  },
}
