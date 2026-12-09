import { describe, expect, it, vi } from 'vitest'
import { AppError } from '../app-error'
import { routedReporter } from './routed-reporter'

const fakeReporter = () => ({ report: vi.fn(), flush: vi.fn(async () => true) })

// Errors thrown in the app's bundle, in Protobase's code, and by Protobase for what the app must fix.
const bundleThrown = Object.assign(new Error('the app broke'), { stack: 'Error: the app broke\n    at fail (/srv/app/protobase.config.js:3:9)' })
const frameworkThrown = Object.assign(new Error('Protobase broke'), { stack: 'Error: Protobase broke\n    at start (/opt/protobase/protobase-serve.js:10:2)' })
const userFacing = new AppError('auth.organizations takes { enabled: true }')
const isAppFile = (file: string) => file.startsWith('/srv/app/')

// The errors each reporter received.
const received = (setup: { app?: boolean; framework?: boolean; frameworkToApp?: boolean }) => {
  const app = setup.app ? fakeReporter() : undefined
  const framework = setup.framework ? fakeReporter() : undefined
  const reporter = routedReporter({ ...(app && { app }), ...(framework && { framework }), frameworkToApp: setup.frameworkToApp ?? false, isAppFile })
  for (const error of [bundleThrown, frameworkThrown, userFacing]) reporter?.report(error)
  const errors = (target?: ReturnType<typeof fakeReporter>) => target?.report.mock.calls.map(([error]) => error)
  return { app: errors(app), framework: errors(framework) }
}

describe('routedReporter', () => {
  it("sends every error to the app's DSN without a framework DSN", () => {
    expect(received({ app: true })).toEqual({ app: [bundleThrown, frameworkThrown, userFacing], framework: undefined })
  })

  it("sends the app's errors to the app's DSN and the rest to the framework's", () => {
    expect(received({ app: true, framework: true })).toEqual({ app: [bundleThrown, userFacing], framework: [frameworkThrown] })
  })

  it("sends the framework's errors to both DSNs when the app's takes them too", () => {
    expect(received({ app: true, framework: true, frameworkToApp: true })).toEqual({ app: [bundleThrown, frameworkThrown, userFacing], framework: [frameworkThrown] })
  })

  it("sends only the framework's errors with the framework's DSN alone, and is off without either", () => {
    expect(received({ framework: true })).toEqual({ app: undefined, framework: [frameworkThrown] })
    expect(routedReporter({ isAppFile })).toBeUndefined()
  })

  it('passes the request on, and flushes both reporters', async () => {
    const app = fakeReporter()
    const framework = fakeReporter()
    const reporter = routedReporter({ app, framework, isAppFile })!
    const request = new Request('http://localhost/api/v1/orders')
    reporter.report(frameworkThrown, request)
    expect(framework.report).toHaveBeenCalledWith(frameworkThrown, request)
    framework.flush.mockResolvedValueOnce(false)
    expect(await reporter.flush(500)).toBe(false)
    expect(app.flush).toHaveBeenCalledWith(500)
    expect(framework.flush).toHaveBeenCalledWith(500)
  })
})
