import { describe, expect, it } from 'vitest'
import { analyticsSettings, consentRecordsSettings } from './consent-settings'

const posthog = { key: ' phc_project ', host: 'https://eu.i.posthog.com/' }
const provider = { url: 'https://central.example.com/api/consent', publicKey: 'PEM', token: 'pat_1' }
const env = { PROTOBASE_POSTHOG_KEY: 'phc_platform', PROTOBASE_POSTHOG_HOST: 'https://eu.i.posthog.com', PROTOBASE_CONSENT_URL: 'https://example.com/privacy' }

describe('the analytics settings', () => {
  it('are off without the option or the environment', () => {
    expect(analyticsSettings(undefined, {})).toBeUndefined()
  })

  it("keep the config's trimmed key, the host and the consent page without a trailing slash", () => {
    expect(analyticsSettings({ posthog, consentUrl: 'https://example.com/privacy/' })).toEqual({ posthog: { key: 'phc_project', host: 'https://eu.i.posthog.com' }, consentUrl: 'https://example.com/privacy' })
  })

  it("come from the platform's environment where the config sets none, the config's own winning", () => {
    expect(analyticsSettings(undefined, env)).toEqual({ posthog: { key: 'phc_platform', host: 'https://eu.i.posthog.com' }, consentUrl: 'https://example.com/privacy' })
    expect(analyticsSettings({ posthog }, env)).toEqual({ posthog: { key: 'phc_project', host: 'https://eu.i.posthog.com' }, consentUrl: 'https://example.com/privacy' })
    const fromEnv = analyticsSettings(undefined, { ...env, PROTOBASE_CONSENT_PROVIDER_URL: provider.url, PROTOBASE_CONSENT_PROVIDER_KEY: 'PEM', PROTOBASE_CONSENT_PROVIDER_TOKEN: 'pat_1' })
    expect(fromEnv?.provider).toEqual(provider)
  })

  it('stop the server on an empty key, an address that is no http(s) URL, or variables that go together set apart', () => {
    expect(() => analyticsSettings({ posthog: { ...posthog, key: ' ' } })).toThrow('auth.analytics.posthog.key is empty')
    expect(() => analyticsSettings({ posthog: { ...posthog, host: 'eu.i.posthog.com' } })).toThrow('auth.analytics.posthog.host is not a URL')
    expect(() => analyticsSettings({ posthog, consentUrl: 'javascript:alert(1)' })).toThrow('auth.analytics.consentUrl must start with https:// or http://')
    expect(() => analyticsSettings(undefined, { PROTOBASE_POSTHOG_KEY: 'phc_platform' })).toThrow('PROTOBASE_POSTHOG_KEY need PROTOBASE_POSTHOG_HOST too')
    expect(() => analyticsSettings(undefined, { ...env, PROTOBASE_CONSENT_PROVIDER_URL: provider.url })).toThrow('PROTOBASE_CONSENT_PROVIDER_URL need PROTOBASE_CONSENT_PROVIDER_KEY and PROTOBASE_CONSENT_PROVIDER_TOKEN too')
  })
})

describe('the consent records', () => {
  it('are kept for analytics without a provider, and with consentRecords alone', () => {
    expect(consentRecordsSettings({ analytics: { posthog } })).toEqual({ readers: ['admin'] })
    expect(consentRecordsSettings(undefined, env)).toEqual({ readers: ['admin'] })
    expect(consentRecordsSettings({ consentRecords: { readers: ['consent_reader'], signingKey: 'KEY' } })).toEqual({ readers: ['consent_reader'], signingKey: 'KEY' })
    expect(consentRecordsSettings({ consentRecords: true }, { PROTOBASE_CONSENT_SIGNING_KEY: 'ENV_KEY' })).toEqual({ readers: ['admin'], signingKey: 'ENV_KEY' })
  })

  it('are not kept without analytics, nor when a provider keeps them', () => {
    expect(consentRecordsSettings(undefined, {})).toBeUndefined()
    expect(consentRecordsSettings({ analytics: { posthog, consentProvider: provider } })).toBeUndefined()
  })
})
