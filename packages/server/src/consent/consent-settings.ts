import { checkedUrl } from '../checked-url'

// Analytics and the consent it rests on, from the config's `auth.analytics` and `auth.consentRecords`, or the
// platform's environment where the config sets none, so a platform turns them on for the apps it runs without
// touching their config. Consent is kept in one of two places: the app's own append-only records, or a consent
// provider, another app that keeps them and answers signed tokens, as a platform's central app does for its apps.

/**
 * The consent provider: the address of its consent endpoints, such as `https://central.example.com/api/consent`, the
 * Ed25519 public key its tokens verify with, SPKI PEM, and the token of a reader role the app asks it with.
 */
export type ConsentProviderOptions = { url: string; publicKey: string; token: string }

/**
 * `auth.analytics`: records the sessions of people whose latest consent choice accepts analytics, in a PostHog project.
 * `posthog.key` is the project's public token and `posthog.host` the address its events go to. `consentUrl` is the
 * deployment's own page where people manage their consent, which the account page links to. `consentProvider` names
 * the app that keeps the consent records, when this one keeps none of its own.
 */
export type AnalyticsOptions = { posthog: { key: string; host: string }; consentUrl?: string; consentProvider?: ConsentProviderOptions }

/**
 * `auth.consentRecords`: the app keeps people's consent choices in its own append-only table, for its own analytics or
 * as a provider for other apps. `readers` are the roles whose tokens may ask it for a person's consent as a provider,
 * `admin` by default; `signingKey` the Ed25519 private key, PKCS #8 PEM, its answers are signed with.
 */
export type ConsentRecordsOptions = { readers?: string[]; signingKey?: string }

/** Analytics once checked: the PostHog project, the consent page, and the consent provider when there is one. */
export type AnalyticsSettings = { posthog: { key: string; host: string }; consentUrl?: string; provider?: ConsentProviderOptions }

/** The consent records once checked: who may read them as a provider, and the key that signs its answers when it is one. */
export type ConsentRecordsSettings = { readers: string[]; signingKey?: string }

type Env = Readonly<Record<string, string | undefined>>

/** The variables a platform sets them with. */
export const analyticsVariables = {
  key: 'PROTOBASE_POSTHOG_KEY',
  host: 'PROTOBASE_POSTHOG_HOST',
  consentUrl: 'PROTOBASE_CONSENT_URL',
  providerUrl: 'PROTOBASE_CONSENT_PROVIDER_URL',
  providerKey: 'PROTOBASE_CONSENT_PROVIDER_KEY',
  providerToken: 'PROTOBASE_CONSENT_PROVIDER_TOKEN',
  signingKey: 'PROTOBASE_CONSENT_SIGNING_KEY',
} as const

const set = (env: Env, name: string) => {
  const value = env[name]?.trim()
  return value ? value : undefined
}

// Variables that go together: all of them, or none
const together = (env: Env, names: readonly string[]) => {
  const given = names.filter((name) => set(env, name) !== undefined)
  if (given.length > 0 && given.length < names.length) throw new Error(`${given.join(' and ')} need ${names.filter((name) => !given.includes(name)).join(' and ')} too`)
  return given.length === names.length
}

const posthogOf = (options: AnalyticsOptions | undefined, env: Env) => {
  if (options) return { key: options.posthog.key, host: options.posthog.host, at: 'auth.analytics.posthog' }
  if (!together(env, [analyticsVariables.key, analyticsVariables.host])) return
  return { key: set(env, analyticsVariables.key)!, host: set(env, analyticsVariables.host)!, at: analyticsVariables.key }
}

const providerOf = (options: AnalyticsOptions | undefined, env: Env): ConsentProviderOptions | undefined => {
  if (options?.consentProvider) return options.consentProvider
  if (!together(env, [analyticsVariables.providerUrl, analyticsVariables.providerKey, analyticsVariables.providerToken])) return
  return { url: set(env, analyticsVariables.providerUrl)!, publicKey: set(env, analyticsVariables.providerKey)!, token: set(env, analyticsVariables.providerToken)! }
}

/**
 * The analytics settings: the config's, else the environment's, each part apart, so a platform may add a consent page
 * or provider to an app's own PostHog project. An empty key, an address that is no http(s) URL, or a provider without
 * its key or token stops the server at startup; without a PostHog project, analytics is off.
 */
export const analyticsSettings = (options: AnalyticsOptions | undefined, env: Env = {}): AnalyticsSettings | undefined => {
  const posthog = posthogOf(options, env)
  if (!posthog) return
  const key = posthog.key.trim()
  if (!key) throw new Error(`${posthog.at === analyticsVariables.key ? analyticsVariables.key : 'auth.analytics.posthog.key'} is empty; copy the project token from the PostHog project settings`)
  const host = checkedUrl(posthog.host, posthog.at === analyticsVariables.key ? analyticsVariables.host : 'auth.analytics.posthog.host')
  const page = options?.consentUrl ?? set(env, analyticsVariables.consentUrl)
  const consentUrl = page === undefined ? undefined : checkedUrl(page, options?.consentUrl !== undefined ? 'auth.analytics.consentUrl' : analyticsVariables.consentUrl)
  const provider = providerOf(options, env)
  return { posthog: { key, host }, ...(consentUrl && { consentUrl }), ...(provider && { provider: { ...provider, url: checkedUrl(provider.url, 'the consent provider') } }) }
}

/**
 * The app's own consent records: on with `auth.consentRecords`, and with analytics that has no consent provider, whose
 * consent must be kept somewhere. The same for `protobase migration`, which makes their table, and the server.
 */
export const consentRecordsSettings = (options: { consentRecords?: true | ConsentRecordsOptions; analytics?: AnalyticsOptions } | undefined, env: Env = {}): ConsentRecordsSettings | undefined => {
  const analytics = analyticsSettings(options?.analytics, env)
  const own = options?.consentRecords
  if (!own && (!analytics || analytics.provider)) return
  const given = own === true || own === undefined ? {} : own
  const signingKey = given.signingKey ?? set(env, analyticsVariables.signingKey)
  return { readers: given.readers ?? ['admin'], ...(signingKey && { signingKey }) }
}
