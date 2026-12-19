import { describe, expect, it } from 'vitest'
import type { AnalyticsConsent } from '@protobase/server'
import { consentCommand } from './consent'

const recorder = () => {
  const calls: AnalyticsConsent[] = []
  const set = async (consent: AnalyticsConsent) => {
    calls.push(consent)
    return { email: consent.email, given: consent.given, at: (consent.at ?? new Date('2026-12-01T09:30:00Z')).toISOString(), source: consent.source }
  }
  return { calls, set }
}

describe('users consent', () => {
  it('records consent given or withdrawn, with where and when, and says what it recorded', async () => {
    const { calls, set } = recorder()
    const out: string[] = []
    await consentCommand(set, { email: 'ann@example.com', state: 'given', source: 'example.com sign-up, cookie banner v3' }, (text) => out.push(text))
    await consentCommand(set, { email: 'ann@example.com', state: 'withdrawn', source: 'support ticket 812', at: '2026-12-02T10:00:00Z' }, (text) => out.push(text))
    expect(calls).toEqual([
      { email: 'ann@example.com', given: true, source: 'example.com sign-up, cookie banner v3' },
      { email: 'ann@example.com', given: false, source: 'support ticket 812', at: new Date('2026-12-02T10:00:00Z') },
    ])
    expect(out).toEqual([
      'ann@example.com: analytics consent given at 2026-12-01T09:30:00.000Z, example.com sign-up, cookie banner v3\n',
      'ann@example.com: analytics consent withdrawn at 2026-12-02T10:00:00.000Z, support ticket 812\n',
    ])
  })

  it('refuses a state other than given or withdrawn, and a time it cannot read, before recording anything', async () => {
    const { calls, set } = recorder()
    await expect(consentCommand(set, { email: 'ann@example.com', state: 'yes', source: 'banner' }, () => {})).rejects.toThrow('"yes" is not a consent state; use given or withdrawn')
    await expect(consentCommand(set, { email: 'ann@example.com', state: 'given', source: 'banner', at: 'yesterday' }, () => {})).rejects.toThrow('"yesterday" is not a time')
    expect(calls).toEqual([])
  })
})
