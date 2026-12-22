import { describe, expect, it } from 'vitest'
import { bannerConsentId } from './banner-cookie'

const cookie = (value: object) => `theme=dark; cc_cookie=${encodeURIComponent(JSON.stringify(value))}; other=1`

describe("the banner's cookie", () => {
  it('gives the consent id cookieconsent keeps in it', () => {
    expect(bannerConsentId(cookie({ categories: ['necessary'], consentId: '6a6c2e1b-7e2f-4b8f' }))).toBe('6a6c2e1b-7e2f-4b8f')
  })

  it('gives none without the cookie, or with an id no banner writes', () => {
    expect(bannerConsentId(undefined)).toBeUndefined()
    expect(bannerConsentId('theme=dark')).toBeUndefined()
    expect(bannerConsentId(cookie({ consentId: 'x"; drop' }))).toBeUndefined()
  })

  it('gives none for a value that is no JSON or no escaped text, as another script may write', () => {
    expect(bannerConsentId('cc_cookie=abc')).toBeUndefined()
    expect(bannerConsentId('cc_cookie=%E0%A4%A')).toBeUndefined()
  })
})
