import { describe, expect, it } from 'vitest'
import { browserReportingSettings } from './browser-reporting-settings'

const server = 'https://public@errors.example.com/42'
const browser = 'https://public@errors.example.com/43'

describe('browserReportingSettings', () => {
  it("is the server's DSN and tags when the browser names none of its own", () => {
    expect(browserReportingSettings({ dsn: server, environment: 'staging', tags: { app: 'console' } }, { PROTOBASE_SENTRY_RELEASE: 'a1b2c3' })).toEqual({ dsn: server, environment: 'staging', release: 'a1b2c3', tags: { app: 'console' } })
    expect(browserReportingSettings(undefined, { PROTOBASE_SENTRY_DSN: server })).toEqual({ dsn: server })
  })

  it('sends the browser to a project of its own, the option over the environment, with its tags besides', () => {
    expect(browserReportingSettings({ dsn: server, tags: { app: 'console' }, browser: { dsn: browser, tags: { page: 'console' } } }, { PROTOBASE_BROWSER_SENTRY_DSN: 'https://other@errors.example.com/7' })).toEqual({ dsn: browser, tags: { app: 'console', page: 'console' } })
    expect(browserReportingSettings(undefined, { PROTOBASE_SENTRY_DSN: server, PROTOBASE_BROWSER_SENTRY_DSN: ` ${browser} ` })).toEqual({ dsn: browser })
    // Only the browser reports, with no server DSN at all
    expect(browserReportingSettings({ browser: { tags: { page: 'console' } } }, { PROTOBASE_BROWSER_SENTRY_DSN: browser })).toEqual({ dsn: browser, tags: { page: 'console' } })
  })

  it("keeps URL queries only when the app's config says so", () => {
    expect(browserReportingSettings({ dsn: server, browser: { urlQueries: true } }, {})).toEqual({ dsn: server, urlQueries: true })
    expect(browserReportingSettings({ dsn: server, browser: { urlQueries: false } }, {})).toEqual({ dsn: server })
  })

  it('is off without a DSN, or when reporting or the browser is turned off', () => {
    expect(browserReportingSettings(undefined, {})).toBeUndefined()
    expect(browserReportingSettings(false, { PROTOBASE_BROWSER_SENTRY_DSN: browser })).toBeUndefined()
    expect(browserReportingSettings({ dsn: server, browser: false }, {})).toBeUndefined()
  })

  it('refuses a DSN or a tag the tracker cannot take, naming where it came from but not the DSN', () => {
    expect(() => browserReportingSettings(undefined, { PROTOBASE_BROWSER_SENTRY_DSN: 'https://secretkey@errors.example.com/' })).toThrow(expect.objectContaining({ message: expect.stringContaining('PROTOBASE_BROWSER_SENTRY_DSN') }))
    expect(() => browserReportingSettings(undefined, { PROTOBASE_BROWSER_SENTRY_DSN: 'https://secretkey@errors.example.com/' })).toThrow(expect.objectContaining({ message: expect.not.stringContaining('secretkey') }))
    expect(() => browserReportingSettings({ browser: { dsn: 'errors.example.com/43' } }, {})).toThrow('options.errorReporting.browser.dsn')
    expect(() => browserReportingSettings({ dsn: server, browser: { tags: { 'a b': 'x' } } }, {})).toThrow('options.errorReporting.browser.tags: "a b" is no tag name')
  })
})
