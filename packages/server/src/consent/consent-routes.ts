import { Hono } from 'hono'
import type { Db } from '@protobase/query'
import { clientAddress } from '../forms/rate-limit'
import type { Limiter } from '../limits/limiter'
import { jsonBody, jsonOnly, limitedBody } from '../notifications/history-request'
import { ownSignInUser } from '../notifications/caller'
import { anonymousSession } from '../anonymous'
import { badRequest, forbidden, HttpProblem, MissingCredentials } from '../problem'
import type { AdminEnv, Authenticator, Session } from '../types'
import { bannerConsentId } from './banner-cookie'
import { consentChoice } from './consent-choice'
import type { ConsentRecordsSettings } from './consent-settings'
import { latestOfUser, linkConsent, recordConsent, type ConsentState } from './consent-store'
import { signConsentToken } from './consent-token'

// Each answer is one person's at a path that is the same for everyone: no cache may keep it.
const noStore = { 'Cache-Control': 'no-store' }

/** Where people's own choices are kept: the app's own records, or a provider read for the session. */
export type ConsentSource =
  | { kind: 'records'; db: Db; settings: ConsentRecordsSettings; limiter: Limiter; userIdOf: (email: string) => Promise<string | undefined> }
  | { kind: 'provider'; read: (sessionId: string, email: string) => Promise<ConsentState | undefined> }

const answer = (state: ConsentState | undefined) => ({ consent: state ?? null })

// Someone signed in as themselves, with their own session, as a choice is theirs alone: never staff signed in as them
const own = (session: Session) => ownSignInUser(session, 'record or read their consent')

const recordsRoutes = (app: Hono<AdminEnv>, { db, settings, limiter, userIdOf }: Extract<ConsentSource, { kind: 'records' }>) => {
  // Their latest choice, with the one their browser's banner made before they signed in linked to them first
  app.get('/', async (c) => {
    const userId = own(c.get('session'))
    const consentId = bannerConsentId(c.req.header('cookie'))
    return c.json(answer(consentId ? await linkConsent(db, consentId, userId) : await latestOfUser(db, userId)), 200, noStore)
  })

  // A choice of a visitor's or of someone signed in, appended; a visitor's under its consent id alone
  app.post('/', jsonOnly, limitedBody, async (c) => {
    const session = c.get('session')
    const userId = session.anonymous ? undefined : own(session)
    const wait = await limiter.take(`consent|${clientAddress(c.req.raw.headers)}`, { window: 60, max: 20 })
    if (wait > 0) throw new HttpProblem(429, 'too-many-choices', 'Too Many Requests', 'Choices were sent too often; wait a minute', {}, { 'Retry-After': String(wait) })
    const choice = consentChoice(await jsonBody(c))
    const source = `banner on ${c.req.header('origin') ?? 'the app'}`
    const id = await recordConsent(db, choice, { ...(userId !== undefined && { userId }), source })
    return c.json({ id }, 201, noStore)
  })

  // A browser's choices from before sign-in linked to the person now signed in
  app.post('/link', jsonOnly, limitedBody, async (c) => {
    const userId = own(c.get('session'))
    const body = (await jsonBody(c)) as { consentId?: unknown } | undefined
    if (typeof body?.consentId !== 'string') throw badRequest('invalid-consent', 'Send { consentId }, the banner\'s id for the browser')
    return c.json(answer(await linkConsent(db, body.consentId, userId)), 200, noStore)
  })

  // As a provider: a person's choice, signed, for an app that keeps none, asked with a token of a reader role
  app.post('/token', jsonOnly, limitedBody, async (c) => {
    const session = c.get('session')
    if (!settings.signingKey) throw forbidden('not-a-consent-provider', 'This app signs no consent tokens: set PROTOBASE_CONSENT_SIGNING_KEY or auth.consentRecords.signingKey')
    if (session.anonymous || !session.user.roles.some((role) => settings.readers.includes(role))) throw forbidden('consent-reader-only', `Only ${settings.readers.join(' or ')} may read people's consent`)
    const body = (await jsonBody(c)) as { email?: unknown } | undefined
    if (typeof body?.email !== 'string' || !body.email.includes('@')) throw badRequest('invalid-consent', 'Send { email }, the person whose choice to read')
    const userId = await userIdOf(body.email)
    const state = userId === undefined ? undefined : await latestOfUser(db, userId)
    return c.json({ token: await signConsentToken(settings.signingKey, body.email, state) }, 200, noStore)
  })
}

const providerRoutes = (app: Hono<AdminEnv>, { read }: Extract<ConsentSource, { kind: 'provider' }>) => {
  // Their latest choice as the provider answers it for their session
  app.get('/', async (c) => {
    const session = c.get('session')
    own(session)
    const email = session.user.email
    if (!email || !session.signIn?.session) return c.json(answer(undefined), 200, noStore)
    return c.json(answer(await read(session.signIn.session, email)), 200, noStore)
  })
}

/**
 * The consent endpoints, mounted at `consentPath` behind the API's authenticator: `GET /` the caller's latest choice,
 * which the shell reads before it records anything; with the app's own records, `POST /` appends a choice as a cookie
 * banner gives it, `POST /link` links a browser's choices from before sign-in, and, as a provider, `POST /token` signs
 * a person's choice for another app. Nothing changes or removes a choice.
 */
export const consentRoutes = (source: ConsentSource) => {
  const app = new Hono<AdminEnv>()
  if (source.kind === 'records') recordsRoutes(app, source)
  else providerRoutes(app, source)
  return app
}

/**
 * The caller of the consent endpoints: `authenticate`'s, and a visitor without any credential, whatever roles the app
 * declares, as a cookie banner records a visitor's choice before anyone signs in. An invalid credential is still refused.
 */
export const consentCaller = (authenticate: Authenticator): Authenticator => async (request) => {
  try {
    return await authenticate(request)
  } catch (error) {
    if (error instanceof MissingCredentials) return anonymousSession()
    throw error
  }
}
