import { describe, expect, it } from 'vitest'
import { addressSubject, sessionSid } from './session-ids'

describe('sessionSid', () => {
  it('is the same for one session and app, another for another app or session, and reveals neither', async () => {
    const sid = await sessionSid('https://shop.example.com', 'session-1')
    expect(await sessionSid('https://shop.example.com', 'session-1')).toBe(sid)
    expect(await sessionSid('https://farm.example.com', 'session-1')).not.toBe(sid)
    expect(await sessionSid('https://shop.example.com', 'session-2')).not.toBe(sid)
    expect(sid).not.toContain('session-1')
    expect(sid).toMatch(/^[A-Za-z0-9_-]{43}$/)
  })
})

describe('addressSubject', () => {
  it('is the same for one address and another for another, and reveals neither', async () => {
    const subject = await addressSubject('sanne@example.com')
    expect(await addressSubject('sanne@example.com')).toBe(subject)
    expect(await addressSubject('ana@example.com')).not.toBe(subject)
    expect(subject).not.toContain('sanne')
    expect(subject).toMatch(/^[A-Za-z0-9_-]{43}$/)
  })
})
