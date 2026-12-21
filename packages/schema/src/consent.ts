/** Where an app's consent endpoints are, under its API's system path, and their parts. */
export const consentPath = (systemPath: string, part?: 'link' | 'token') => `${systemPath}/consent${part === undefined ? '' : `/${part}`}`

/** A person's latest consent choice as the app answers it: the record that holds it, whether it accepts analytics, and when it was recorded. */
export type ConsentState = { id: string; analytics: boolean; recordedAt: string }

/** A choice as cookieconsent's `getCookie()` gives it, which the app records as it is. */
export type BannerChoice = {
  consentId: string
  acceptType: 'all' | 'necessary' | 'custom'
  acceptedCategories: string[]
  rejectedCategories: string[]
  revision: number
  consentTimestamp: string
  lastConsentTimestamp: string
}
