import { checkedUrl } from '../../checked-url'

/**
 * `auth.analytics`: records the sessions of people who consented, in a PostHog project. `posthog.key` is the project's
 * public token and `posthog.host` the address its events go to, such as `https://eu.i.posthog.com`. `consentUrl` is the
 * deployment's own page where people manage their consent, which the account page links to; unset, it shows no link.
 * Protobase never asks for consent: the deployment records it on each user (`setAnalyticsConsent`).
 */
export type AnalyticsOptions = { posthog: { key: string; host: string }; consentUrl?: string }

/** The analytics settings once checked: both addresses without a trailing slash. */
export type AnalyticsSettings = { posthog: { key: string; host: string }; consentUrl?: string }

/** The checked settings; an empty key or an address that is no http(s) URL stops the server at startup. */
export const analyticsSettings = (options: AnalyticsOptions | undefined): AnalyticsSettings | undefined => {
  if (!options) return
  const key = options.posthog.key.trim()
  if (!key) throw new Error('auth.analytics.posthog.key is empty; copy the project token from the PostHog project settings')
  const host = checkedUrl(options.posthog.host, 'auth.analytics.posthog.host')
  const consentUrl = options.consentUrl === undefined ? undefined : checkedUrl(options.consentUrl, 'auth.analytics.consentUrl')
  return { posthog: { key, host }, ...(consentUrl && { consentUrl }) }
}
