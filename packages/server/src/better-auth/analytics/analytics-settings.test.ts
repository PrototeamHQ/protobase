import { describe, expect, it } from 'vitest'
import { analyticsSettings } from './analytics-settings'

const posthog = { key: ' phc_project ', host: 'https://eu.i.posthog.com/' }

describe('the analytics settings', () => {
  it('are off without the option', () => {
    expect(analyticsSettings(undefined)).toBeUndefined()
  })

  it('keep the trimmed key, the host and the consent page without a trailing slash', () => {
    expect(analyticsSettings({ posthog })).toEqual({ posthog: { key: 'phc_project', host: 'https://eu.i.posthog.com' } })
    expect(analyticsSettings({ posthog, consentUrl: 'https://example.com/privacy/' })).toEqual({ posthog: { key: 'phc_project', host: 'https://eu.i.posthog.com' }, consentUrl: 'https://example.com/privacy' })
  })

  it('stop the server on an empty key or an address that is no http(s) URL', () => {
    expect(() => analyticsSettings({ posthog: { ...posthog, key: ' ' } })).toThrow('auth.analytics.posthog.key is empty')
    expect(() => analyticsSettings({ posthog: { ...posthog, host: 'eu.i.posthog.com' } })).toThrow('auth.analytics.posthog.host is not a URL')
    expect(() => analyticsSettings({ posthog, consentUrl: 'javascript:alert(1)' })).toThrow('auth.analytics.consentUrl must start with https:// or http://')
  })
})
