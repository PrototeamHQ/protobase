import { describe, expect, it } from 'vitest'
import { consentChoice } from './consent-choice'

// A choice as cookieconsent's getCookie() gives it
const banner = {
  consentId: '6a6c2e1b-7e2f-4b8f-9e0a-1a2b3c4d5e6f',
  acceptType: 'custom',
  acceptedCategories: ['necessary', 'analytics'],
  rejectedCategories: ['marketing'],
  revision: 3,
  consentTimestamp: '2026-12-19T10:00:00.000Z',
  lastConsentTimestamp: '2026-12-19T10:05:00.000Z',
}

describe('a consent choice', () => {
  it("takes cookieconsent's fields as they are", () => {
    expect(consentChoice(banner)).toEqual({
      consentId: banner.consentId,
      acceptType: 'custom',
      accepted: ['necessary', 'analytics'],
      rejected: ['marketing'],
      revision: 3,
      givenAt: new Date('2026-12-19T10:00:00.000Z'),
      lastGivenAt: new Date('2026-12-19T10:05:00.000Z'),
    })
  })

  it('refuses what no banner gives', () => {
    expect(() => consentChoice([])).toThrow('Send the choice as cookieconsent gives it')
    expect(() => consentChoice({ ...banner, consentId: 'x' })).toThrow('consentId is the banner')
    expect(() => consentChoice({ ...banner, acceptType: 'some' })).toThrow('acceptType is all, necessary or custom')
    expect(() => consentChoice({ ...banner, revision: -1 })).toThrow('revision is the notice')
    expect(() => consentChoice({ ...banner, acceptedCategories: ['Analytics!'] })).toThrow('acceptedCategories is a list of up to 20 purposes')
    expect(() => consentChoice({ ...banner, rejectedCategories: ['analytics'] })).toThrow('"analytics" is both accepted and rejected')
    expect(() => consentChoice({ ...banner, consentTimestamp: 'yesterday' })).toThrow('consentTimestamp is an ISO time')
  })
})
