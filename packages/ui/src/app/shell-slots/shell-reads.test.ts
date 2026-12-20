import { describe, expect, it } from 'vitest'
import { filledShellQuery, pollAfter, shellConditionHolds } from './shell-reads'

describe("the shell's reads", () => {
  it("fill their query from the page's address, empty for a parameter it does not have", () => {
    expect(filledShellQuery({ upgrade: '{{@params.upgrade}}', app: 'app-{{@params.app}}', full: true }, { upgrade: 'done' })).toEqual({ upgrade: 'done', app: 'app-', full: 'true' })
  })

  it('leave out a parameter whose whole slot has no value, as a FunctionData does, so both read under one key', () => {
    expect(filledShellQuery({ upgrade: '{{@params.upgrade}}' }, {})).toEqual({})
    expect(filledShellQuery({ upgrade: '{{@params.upgrade}}', app: 'app-{{@params.app}}' }, {})).toEqual({ app: 'app-' })
  })

  it("decide a poll's conditions on the address and on the read's answer", () => {
    expect(shellConditionHolds("@params.upgrade = 'done'", { upgrade: 'done' })).toBe(true)
    expect(shellConditionHolds("@params.upgrade = 'done'", {})).toBe(false)
    expect(shellConditionHolds('@data.billing.subscribed = true', {}, { billing: { subscribed: true } })).toBe(true)
    expect(shellConditionHolds('@data.billing.subscribed = true', {}, {})).toBe(false)
  })

  it('end a poll once its condition holds of an answer, or it read as many times as it may', () => {
    const spec = { when: "@params.upgrade = 'done'", until: '@data.billing.subscribed = true', every: 2, times: 3 }
    const started = { at: '/apps?upgrade=done', query: { upgrade: 'done' }, since: 0, tries: 0, done: false }
    const waiting = pollAfter(started, spec, 'billing', {}, { subscribed: false }, 10)
    expect(waiting).toEqual({ ...started, since: 10, tries: 1, done: false })
    expect(pollAfter(waiting, spec, 'billing', {}, { subscribed: true }, 20)).toEqual({ ...started, since: 20, tries: 2, done: true })
    expect(pollAfter({ ...waiting, tries: 2 }, spec, 'billing', {}, undefined, 30)).toEqual({ ...started, since: 30, tries: 3, done: true })
  })
})
