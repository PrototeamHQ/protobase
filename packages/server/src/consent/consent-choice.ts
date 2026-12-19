import { badRequest } from '../problem'

// A consent choice as a cookie banner gives it, the fields of cookieconsent's own: the browser's consent id, how the
// person accepted, the purposes they accepted and rejected, the notice's revision and when they chose.

/** How the person chose: every purpose, only the necessary ones, or some. */
export type AcceptType = 'all' | 'necessary' | 'custom'

/** A choice to record, as the server takes it. */
export type ConsentChoice = {
  consentId: string
  acceptType: AcceptType
  accepted: string[]
  rejected: string[]
  revision: number
  givenAt: Date
  lastGivenAt: Date
}

const acceptTypes: readonly string[] = ['all', 'necessary', 'custom']
const consentIdPattern = /^[A-Za-z0-9_-]{8,100}$/
const purposePattern = /^[a-z][a-z0-9_-]{0,39}$/

const purposes = (value: unknown, name: string) => {
  if (!Array.isArray(value) || value.length > 20 || !value.every((item) => typeof item === 'string' && purposePattern.test(item))) {
    throw badRequest('invalid-consent', `${name} is a list of up to 20 purposes, each lowercase words such as analytics`)
  }
  return [...new Set(value as string[])]
}

const time = (value: unknown, name: string) => {
  const at = typeof value === 'string' ? new Date(value) : undefined
  if (!at || Number.isNaN(at.getTime())) throw badRequest('invalid-consent', `${name} is an ISO time, such as 2026-12-19T10:00:00Z`)
  return at
}

/**
 * The choice `body` holds, as cookieconsent's `getCookie()` gives it: `consentId`, `acceptType`, `acceptedCategories`,
 * `rejectedCategories`, `revision`, `consentTimestamp` and `lastConsentTimestamp`. Refuses anything else, and a purpose
 * both accepted and rejected.
 */
export const consentChoice = (body: unknown): ConsentChoice => {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw badRequest('invalid-consent', 'Send the choice as cookieconsent gives it: { consentId, acceptType, acceptedCategories, rejectedCategories, revision, consentTimestamp, lastConsentTimestamp }')
  const given = body as Record<string, unknown>
  if (typeof given.consentId !== 'string' || !consentIdPattern.test(given.consentId)) throw badRequest('invalid-consent', 'consentId is the banner\'s id for the browser: 8 to 100 letters, digits, - and _')
  if (typeof given.acceptType !== 'string' || !acceptTypes.includes(given.acceptType)) throw badRequest('invalid-consent', 'acceptType is all, necessary or custom')
  if (!Number.isInteger(given.revision) || (given.revision as number) < 0) throw badRequest('invalid-consent', 'revision is the notice\'s revision, a whole number from 0')
  const accepted = purposes(given.acceptedCategories, 'acceptedCategories')
  const rejected = purposes(given.rejectedCategories, 'rejectedCategories')
  const both = accepted.find((purpose) => rejected.includes(purpose))
  if (both) throw badRequest('invalid-consent', `"${both}" is both accepted and rejected`)
  return { consentId: given.consentId, acceptType: given.acceptType as AcceptType, accepted, rejected, revision: given.revision as number, givenAt: time(given.consentTimestamp, 'consentTimestamp'), lastGivenAt: time(given.lastConsentTimestamp, 'lastConsentTimestamp') }
}
