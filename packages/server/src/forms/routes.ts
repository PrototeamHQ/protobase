import { Hono } from 'hono'
import type { Db } from '@protobase/query'
import type { FormAsked } from '@protobase/schema'
import { encodeKey, readRecordText, recordAddressText } from '@protobase/schema/internal'
import { anonymousSession } from '../anonymous'
import { limitBody, maxUnauthenticatedBodyBytes } from '../body-limit'
import type { Deps } from '../deps'
import { badRequest, HttpProblem, notFound, unauthorized } from '../problem'
import type { Entry } from '../registry'
import { requestAccess, requireOperation } from '../request-access'
import type { AdminEnv, Authenticator, Row, Session } from '../types'
import { runWrite } from '../write-pipeline'
import type { ServedForm } from './check-forms'
import { formResponse } from './form-response'
import { acceptedTags } from '../locale/request-locale'
import { findAbout, listForms } from './list-forms'
import { clientAddress } from './rate-limit'
import type { FormsRuntime } from './runtime'
import { atQuestion, findSourcedForm, formWrite } from './sourced-form'
import { mayFinishLater, notFinishedLater, openSubmission, saveSubmission, uploadToSubmission, type SavedForm } from './submission'
import { uploadAnswer } from './upload-answer'
import { wouldReopen } from './would-reopen'
import { snapshotReadTransaction } from '../transactions'

const refusedProof = {
  invalid: 'The check that you are not a bot failed; send the form again',
  expired: 'The check that you are not a bot expired; send the form again',
  replayed: 'This check was already used; send the form again',
}

const noSuchRecord = () => notFound('There is no such record')

// As a `.prepare()` refuses a record of the form's `about` field
const refusedAbout = () => new HttpProblem(422, 'invalid-record', 'Unprocessable Content', 'There is no such record', { errors: [{ field: 'about', code: 'invalid-value', message: 'There is no such record' }] })

const notServed = (name: string) => notFound(`There is no form "${name}"`)

/**
 * Beside the API: `GET <systemPath>/forms/<name>` describes a form, `GET .../<name>:challenge` hands out a public form's
 * bot check, and `POST .../<name>` with `{ values, proof, version }` creates the form's record. A public form asks for no
 * sign-in: it is sent as the anonymous role, limited to the form's fields, after the rate limit and the check. A form for
 * people who sign in is sent as the person, who must be allowed to create its record. It answers `204`: whoever fills in
 * the form does not read the record back. `POST .../<name>:upload?field=<question>` takes a file for a question of a form
 * for people who sign in, and `GET <systemPath>/forms?about=<resource>/<key>` lists the forms they may fill in. With
 * `draft: true` a form is saved unfinished, and `?submission=<key>` opens, sends and uploads to one that was saved, as its person.
 */
export const formRoutes = (deps: Deps, runtime: FormsRuntime, authenticate: Authenticator) => {
  const app = new Hono<AdminEnv>()
  const find = async (target: string, asked: Omit<FormAsked, 'name'> = {}, { db }: Pick<Deps, 'db'> = deps) => {
    const colon = target.indexOf(':')
    const name = colon < 0 ? target : target.slice(0, colon)
    const form = runtime.forms.get(name) ?? (runtime.source && (await findSourcedForm({ ...deps, db }, runtime.source, { name, ...asked })))
    if (!form) throw notServed(name)
    return { form, action: colon < 0 ? '' : target.slice(colon + 1) }
  }

  const entryOf = (form: ServedForm, resource: string) => {
    const entry = deps.registry.find(resource)
    if (!entry) throw new Error(`The form "${form.template.name}" creates a record of "${resource}", which is no resource of the app`)
    return entry
  }

  // Whoever names a record signs in before the form is looked up, as only forms for people who sign in are about one: a
  // form that is there for one resource and not for another would tell a visitor what it is about
  const signedInFor = async (about: unknown, request: Request) => (about === undefined ? undefined : authenticate(request))

  // The person signed in, whose organization's form it must be. To a visitor with a key of their own, who is nobody signed
  // in, a form for people who sign in is not there.
  const personOf = async ({ template, sourced }: ServedForm, request: Request, signedIn?: Session): Promise<Session> => {
    const tenant = sourced?.tenant
    const session = signedIn ?? (await authenticate(request))
    if (session.anonymous) throw notServed(template.name)
    if (tenant !== undefined && (session.tenant === undefined || String(session.tenant) !== String(tenant))) throw notServed(template.name)
    return session
  }

  // Who sends the form: a visitor, in the organization the form is of, or the person signed in
  const senderOf = async (form: ServedForm, request: Request, signedIn?: Session): Promise<Session> => {
    const tenant = form.sourced?.tenant
    return form.template.access === 'public' ? { ...anonymousSession(), ...(tenant !== undefined && { tenant }) } : personOf(form, request, signedIn)
  }

  // Runs `use` on a filled-in form for the person signed in, also one of a public form. Who they are comes first, and one
  // they may not read answers as one that is not there, so nobody learns which there are.
  const withSaved = async <T>(target: string, submission: string, request: Request, use: (saved: SavedForm, reading: Deps) => Promise<T>, { snapshot = false } = {}) => {
    // Before a snapshot holds a connection, as signing in may need one too
    const signedIn = await authenticate(request)
    if (signedIn.anonymous) throw unauthorized('Sign in to open a filled-in form')
    const open = async (reading: Deps) => {
      const { form, action } = await find(target, { submission }, reading)
      const { name } = form.template
      if (!form.sourced || (action !== '' && action !== 'upload')) throw notServed(name)
      const session = await personOf(form, request, signedIn)
      const entry = entryOf(form, form.sourced.creates.resource)
      if (!(await requestAccess(reading, entry, session)).resolved.operations.read) throw notServed(name)
      try {
        return await use({ form, sourced: form.sourced, entry, session, key: submission }, reading)
      } catch (error) {
        if (!(error instanceof HttpProblem)) throw error
        throw error.status === 404 ? notServed(name) : atQuestion(form.sourced, error)
      }
    }
    return snapshot ? snapshotReadTransaction(deps.db, deps.statementTimeoutMs, (trx) => open({ ...deps, db: trx })) : open(deps)
  }

  // What the person signed in may do with the record the form makes, which they must be allowed to create
  const createAccess = async (form: ServedForm, session: Session) => {
    const access = await requestAccess(deps, entryOf(form, formWrite(form, {}).resource), session)
    requireOperation(access, 'create')
    return access
  }

  // The same for who sends the form; nothing for a visitor
  const senderAccess = async (form: ServedForm, request: Request, signedIn?: Session) => {
    const session = await senderOf(form, request, signedIn)
    return form.template.access === 'public' ? undefined : createAccess(form, session)
  }

  // The one check every route puts the record it is given through, before anything else of it is used: the form is about
  // records, and its sender, someone signed in, may read this one. One they may not read is refused as one that is not there.
  const subjectOf = async (form: ServedForm, session: Session, about: string | undefined, refused = noSuchRecord) => {
    if (about === undefined) return
    if (form.template.access === 'public' || form.sourced?.creates.about === undefined) throw notFound('This form is about no record')
    const record = await findAbout(deps, session, about)
    if (!record) throw refused()
    return record
  }

  const checkVisitor = async ({ template }: ServedForm, request: Request, proof: unknown) => {
    const wait = await deps.limiter.take(`forms|${template.name}|${clientAddress(request.headers)}`, { window: 60, max: template.perMinute })
    if (wait > 0) throw new HttpProblem(429, 'too-many-submissions', 'Too Many Requests', 'This form was sent too often; wait a minute and send it again', {}, { 'Retry-After': String(wait) })
    const verdict = await runtime.challenges.verify(template.name, proof)
    if (verdict !== 'ok') throw badRequest('bot-check-failed', refusedProof[verdict])
  }

  // Undoes the save of a draft its person could not open again, by opening it as its page does
  const opensAgain = (form: ServedForm, entry: Entry, session: Session) => async (trx: Db, record: Row) => {
    const reading = { ...deps, db: trx }
    const key = encodeKey(entry.model.primaryKey.map((name) => record[name] as string | number))
    try {
      const { form: saved } = await find(form.template.name, { submission: key }, reading)
      if (!saved.sourced) throw notServed(form.template.name)
      await openSubmission(reading, { form: saved, sourced: saved.sourced, entry, session, key })
    } catch (error) {
      if (error instanceof HttpProblem && (error.status === 403 || error.status === 404)) throw notFinishedLater()
      throw error
    }
  }

  // Whether the form's page has Finish later for this person: only when what they would save opens again
  const offersLater = async (form: ServedForm, session: Session) =>
    form.sourced !== undefined && (await mayFinishLater(deps, form.sourced, session)) && wouldReopen(deps, entryOf(form, form.sourced.creates.resource), session, formWrite(form, {}, { draft: true }).body as Row)

  app.get('/', async (c) => {
    const session = await authenticate(c.req.raw)
    if (session.anonymous) throw unauthorized('Sign in to see the forms you may fill in')
    const about = c.req.query('about')
    const record = about === undefined ? undefined : await findAbout(deps, session, about)
    if (about !== undefined && !record) throw noSuchRecord()
    return c.json(await listForms(deps, runtime, session, record), 200, { 'Cache-Control': 'private, no-store' })
  })

  app.get('/:target', async (c) => {
    // Its texts are in the visitor's language, which a cache between must keep apart
    c.header('Vary', 'Accept-Language', { append: true })
    const languages = acceptedTags(c.req.header('accept-language') ?? '')
    const submission = c.req.query('submission')
    if (submission !== undefined) {
      // In one snapshot, as another save in between would give the ETag of one version with the files of the one before
      const opened = await withSaved(c.req.param('target'), submission, c.req.raw, async (saved, reading) => ({ ...formResponse(deps, saved.form, languages), ...(await openSubmission(reading, saved)) }), { snapshot: true })
      return c.json(opened, 200, { 'Cache-Control': 'private, no-store' })
    }
    const about = c.req.query('about')
    // Opened about a record it is not for, it would only be refused once it is filled in
    const resource = readRecordText(about ?? '')?.resource
    const signedIn = await signedInFor(about, c.req.raw)
    const { form, action } = await find(c.req.param('target'), { ...(resource !== undefined && { about: resource }) })
    if (action === 'challenge' && form.template.access !== 'public') throw notServed(form.template.name)
    if (action === 'challenge') return c.json(await runtime.challenges.issue(form.template.name), 200, { 'Cache-Control': 'no-store' })
    if (action !== '') throw notFound(`There is no method ":${action}"`)
    const access = await senderAccess(form, c.req.raw, signedIn)
    if (access) c.header('Cache-Control', 'private, no-store')
    const subject = await subjectOf(form, access?.session ?? anonymousSession(), about)
    return c.json({ ...formResponse(deps, form, languages), ...(access && (await offersLater(form, access.session)) && { drafts: true }), ...(subject && { about: subject }) })
  })

  // The raw file is the body, so the version comes in the address
  app.post('/:target{[^/:]+:upload}', async (c) => {
    const submission = c.req.query('submission')
    if (submission !== undefined) return c.json(await withSaved(c.req.param('target'), submission, c.req.raw, (saved) => uploadToSubmission(deps, saved, c.req.raw)), 201)
    const version = c.req.query('version')
    const about = c.req.query('about')
    const resource = readRecordText(about ?? '')?.resource
    const signedIn = await signedInFor(about, c.req.raw)
    const { form } = await find(c.req.param('target'), { ...(version !== undefined && { version }), ...(resource !== undefined && { about: resource }) })
    const access = await senderAccess(form, c.req.raw, signedIn)
    await subjectOf(form, access?.session ?? anonymousSession(), about)
    return c.json(await uploadAnswer(deps, form, access, c.req.raw), 201)
  })

  app.post('/:target', limitBody(maxUnauthenticatedBodyBytes), async (c) => {
    if (c.req.param('target').includes(':')) throw notFound('A form is sent to its own address, without a method')
    const body: unknown = await c.req.json()
    if (typeof body !== 'object' || body === null || Array.isArray(body)) throw badRequest('invalid-submission', 'Send the form as { values, proof }')
    const { values, proof, version, about, ...options } = body as { values?: unknown; proof?: unknown; version?: unknown; about?: unknown; draft?: unknown }
    // Anything else would send, and lock once signed, what was meant to stay unfinished
    if (options.draft !== undefined && typeof options.draft !== 'boolean') throw badRequest('invalid-submission', 'Give draft as true or false')
    const draft = options.draft === true
    const record = typeof about === 'string' ? readRecordText(about) : undefined
    if (about !== undefined && !record) throw badRequest('invalid-submission', 'Give the record the form is about as <resource>/<key>')
    const submission = c.req.query('submission')
    if (submission !== undefined) {
      if (typeof values !== 'object' || values === null) throw badRequest('invalid-submission', 'Give the answers by question')
      await withSaved(c.req.param('target'), submission, c.req.raw, (saved) => saveSubmission(deps, saved, { ifMatch: c.req.header('if-match') ?? null, values, draft, accepts: opensAgain(saved.form, saved.entry, saved.session) }))
      return draft ? c.json({ submission }) : c.body(null, 204)
    }
    const signedIn = await signedInFor(about, c.req.raw)
    const { form } = await find(c.req.param('target'), { ...(typeof version === 'string' && { version }), ...(record && { about: record.resource }) })
    const session = await senderOf(form, c.req.raw, signedIn)
    const isPublic = form.template.access === 'public'
    if (isPublic) await checkVisitor(form, c.req.raw, proof)
    else await createAccess(form, session)
    await subjectOf(form, session, record && recordAddressText(record), refusedAbout)
    const write = formWrite(form, values, { draft, ...(record && { about: [record] }) })
    const entry = entryOf(form, write.resource)
    // Whoever saves it unfinished goes on with it, so they must read it back
    if (draft && !(form.sourced && (await mayFinishLater(deps, form.sourced, session)))) throw notFinishedLater()
    // Sent without reading the record back, so whoever may only create it can fill in the form. A visitor sends no other
    // than a public form, which is itself the rule of who may send it where a source made it.
    const filled = { fields: form.sourced ? Object.keys(write.body as object) : form.fields, granted: isPublic && form.sourced !== undefined, ...(form.sourced?.creates.status && { own: [form.sourced.creates.status.field] }), ...(draft && { accepts: opensAgain(form, entry, session) }) }
    try {
      const made = await runWrite(deps, entry, session, { operation: 'create', body: write.body }, filled)
      if (draft) return c.json({ submission: encodeKey(entry.model.primaryKey.map((name) => made.record[name] as string | number)) })
    } catch (error) {
      if (form.sourced && error instanceof HttpProblem) throw atQuestion(form.sourced, error)
      throw error
    }
    return c.body(null, 204)
  })

  return app
}
