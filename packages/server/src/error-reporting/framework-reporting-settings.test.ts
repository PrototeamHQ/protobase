import { describe, expect, it } from 'vitest'
import { frameworkReportingSettings } from './framework-reporting-settings'

const dsn = 'https://public@errors.example.com/42'

describe('frameworkReportingSettings', () => {
  it("is the framework's DSN, its errors kept from the app's DSN unless PROTOBASE_SENTRY_FRAMEWORK_ERRORS is true", () => {
    expect(frameworkReportingSettings({ PROTOBASE_FRAMEWORK_SENTRY_DSN: ` ${dsn} ` })).toEqual({ dsn, toApp: false })
    expect(frameworkReportingSettings({ PROTOBASE_FRAMEWORK_SENTRY_DSN: dsn, PROTOBASE_SENTRY_FRAMEWORK_ERRORS: 'false' })).toEqual({ dsn, toApp: false })
    expect(frameworkReportingSettings({ PROTOBASE_FRAMEWORK_SENTRY_DSN: dsn, PROTOBASE_SENTRY_FRAMEWORK_ERRORS: 'true' })).toEqual({ dsn, toApp: true })
  })

  it("is off without a DSN, so the app's DSN takes every error", () => {
    expect(frameworkReportingSettings({})).toBeUndefined()
    expect(frameworkReportingSettings({ PROTOBASE_FRAMEWORK_SENTRY_DSN: ' ', PROTOBASE_SENTRY_FRAMEWORK_ERRORS: 'true' })).toBeUndefined()
  })

  it('refuses a DSN that cannot be one, or a switch other than true or false', () => {
    expect(() => frameworkReportingSettings({ PROTOBASE_FRAMEWORK_SENTRY_DSN: 'https://errors.example.com/42' })).toThrow('PROTOBASE_FRAMEWORK_SENTRY_DSN has no public key')
    expect(() => frameworkReportingSettings({ PROTOBASE_FRAMEWORK_SENTRY_DSN: dsn, PROTOBASE_SENTRY_FRAMEWORK_ERRORS: 'on' })).toThrow('PROTOBASE_SENTRY_FRAMEWORK_ERRORS must be true or false, not "on"')
  })
})
