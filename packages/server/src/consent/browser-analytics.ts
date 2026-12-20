import type { AnalyticsSettings } from './consent-settings'

/** What a signed-in browser is told of analytics: the PostHog project, whose key is public, and the consent page. */
export type BrowserAnalytics = { posthog: { key: string; host: string }; consentUrl?: string }

/**
 * The analytics settings as `/meta` names them, field by field, so a setting only the server needs, such as the consent
 * provider's token, never reaches a browser, nor one added later without being named here.
 */
export const browserAnalytics = (settings: AnalyticsSettings): BrowserAnalytics => ({
  posthog: { key: settings.posthog.key, host: settings.posthog.host },
  ...(settings.consentUrl && { consentUrl: settings.consentUrl }),
})
