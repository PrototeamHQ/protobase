import { own, type ModuleDeclaration } from '../declaration'

/**
 * Each user's consent to analytics, as the deployment recorded it (`auth.analytics`): given or not, when, and where,
 * such as `example.com sign-up, cookie banner v3`. Null while nothing is recorded, which is no consent.
 */
export const analyticsConsent = {
  id: 'analytics_consent',
  requires: ['auth'],
  tables: {},
  columns: {
    user: {
      analytics_consent: own('analyticsConsent', { type: 'boolean', required: false, input: false }),
      analytics_consent_at: own('analyticsConsentAt', { type: 'date', required: false, input: false }),
      analytics_consent_source: own('analyticsConsentSource', { type: 'string', required: false, input: false }),
    },
  },
} as const satisfies ModuleDeclaration
