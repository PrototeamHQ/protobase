import { sql } from 'kysely'
import { recordText } from '@protobase/schema'
import type { Deps } from '../deps'
import { anyVersion } from '../etag'
import { deletesOf, scheduleRemovedFiles } from '../files/attach'
import { decodeKeyText } from '../key'
import { listRecords } from '../list-service'
import { forbidden, notFound, preconditionRequired } from '../problem'
import { readRecord } from '../read-service'
import { readableRecords } from '../readable-record'
import type { Entry } from '../registry'
import { requestAccess, type RequestAccess } from '../request-access'
import { filterCondition, tableId, whereClause } from '../sql-parts'
import type { Row, Session } from '../types'
import { runWrite } from '../write-pipeline'
import type { ServedForm } from './check-forms'
import { findAbout, type FormSubject } from './list-forms'
import { statusValue } from './sourced-form'
import { uploadAnswer } from './upload-answer'

type Sourced = NonNullable<ServedForm['sourced']>

/** A filled-in form, by the key of its record, and the person who opens it. */
export type SavedForm = { form: ServedForm; sourced: Sourced; entry: Entry; session: Session; key: string }

// Saving gives all the answers anew, so those its editor cannot read would be lost
const unreadAnswers = () => forbidden('access-denied', 'You may not change this form, as you may not read all its answers')

// The files of its answers as its reader gets them, each with its link, by question
const answeredFiles = async (deps: Deps, { files }: Sourced, session: Session) => {
  const questions = Object.entries(files?.keys ?? {})
  const entry = files && deps.registry.find(files.resource)
  if (!entry || questions.length === 0) return {}
  const key = entry.model.primaryKey[0]!
  const { body } = await listRecords(deps, entry, session, { filter: questions.map(([, of]) => `${key} = ${JSON.stringify(of)}`).join(' OR '), fields: `${key},${files.field}`, page_size: String(questions.length) })
  const found = new Map((body.items as Row[]).map((record) => [String(record[key]), record[files.field]]))
  if (!questions.every(([, of]) => found.has(of))) throw unreadAnswers()
  return Object.fromEntries(questions.map(([question, of]) => [question, found.get(of)]))
}

// Whether someone would read a draft of theirs, by the filter of their role too: the record it would be, put to the
// condition of their reads. What is only known once it is saved counts as not read.
const readsOwnDraft = async ({ db }: Deps, access: RequestAccess, { values, status }: Sourced['creates']) => {
  const { full, resolved, session } = access
  if (!resolved.operations.read || !status || resolved.recordChecks.includes('read')) return false
  const draft = { ...values, [status.field]: status.draft, ...(full.author && { [full.author]: session.user.id }), ...(full.tenant && { [full.tenant]: session.tenant }) }
  const row = Object.fromEntries(Object.entries(draft).map(([name, value]) => [full.fields[name]!.column, value]))
  const conditions = filterCondition(full, resolved.rowFilter.read)
  const { rows } = await sql`select from jsonb_populate_record(null::${tableId(full)}, ${JSON.stringify(row)}::jsonb) as t${whereClause(conditions)}`.execute(db)
  return rows.length > 0
}

/** Whether someone may save a form unfinished: they have to read it back to go on with it, its photos and signatures too. */
export const mayFinishLater = async (deps: Deps, { creates, files, reopens }: Sourced, session: Session) => {
  if (!creates.status || !reopens) return false
  const reads = async (resource: string, ...fields: string[]) => {
    const entry = deps.registry.find(resource)
    const access = entry && (await requestAccess(deps, entry, session))
    return access && access.resolved.operations.read && fields.every((field) => Object.hasOwn(access.model.fields, field)) ? access : undefined
  }
  const own = await reads(creates.resource, creates.answers, creates.status.field)
  return own !== undefined && (!files || (await reads(files.resource, files.field)) !== undefined) && (await readsOwnDraft(deps, own, creates))
}

// The records it is about. A source that leaves them out would let anyone past the check below
const subjectsOf = ({ about, creates }: Sourced) => {
  if (creates.about !== undefined && !about) throw new Error(`The form source that makes "${creates.resource}" has to say what a filled-in form is about`)
  return about ?? []
}

export const notFinishedLater = () => forbidden('access-denied', 'You may not finish this form later, as you may not read all of it back')

// Its record as it is, for someone who may change it and read every record it is about, as one who fills in a new form
// must. Opening it, saving or signing it and adding a file to it all start here
const readToChange = async (deps: Deps, { sourced, entry, session, key }: SavedForm) => {
  const read = await readRecord(deps, entry, session, decodeKeyText(entry, key))
  const subjects = subjectsOf(sourced)
  const readable = await readableRecords(deps.db, deps, session, subjects)
  if (!subjects.every((each) => readable.has(recordText(each)))) throw notFound('There is no such record')
  if (!read.permissions.update) throw forbidden('access-denied', 'You may not change this form')
  const { answers, status } = sourced.creates
  if (!Object.hasOwn(read.record, answers)) throw unreadAnswers()
  // A draft would else open as one that was sent
  if (status && !Object.hasOwn(read.record, status.field)) throw forbidden('access-denied', 'You may not change this form, as you may not read whether it was sent')
  return read
}

/**
 * A filled-in form as the page opens it again, for someone who may change it, with the record it is about. `deps` reads
 * one snapshot, the one `saved` was found in, so its ETag, its answers and their files are of one version.
 */
export const openSubmission = async (deps: Deps, saved: SavedForm) => {
  const { sourced, session, key } = saved
  const { record, etag } = await readToChange(deps, saved)
  const { answers, status } = sourced.creates
  const about: FormSubject[] = []
  for (const subject of subjectsOf(sourced)) about.push(...[await findAbout(deps, session, recordText(subject))].filter((each) => each !== undefined))
  const draft = status !== undefined && record[status.field] === status.draft
  return {
    ...(about[0] && { about: about[0] }),
    ...(draft && { drafts: true }),
    submission: { key, etag, draft, ...(about.length > 1 && { about }), answers: { ...(record[answers] as Record<string, unknown>), ...(await answeredFiles(deps, sourced, session)) } },
  }
}

/** Stores a file for a question of a filled-in form, in the version it was begun in, for someone who may change it. */
export const uploadToSubmission = async (deps: Deps, saved: SavedForm, request: Request) => {
  await readToChange(deps, saved)
  return uploadAnswer(deps, saved.form, await requestAccess(deps, saved.entry, saved.session), request)
}

/** Saves a filled-in form again, with all its answers, as an update of its record, and sends it unless it stays a draft. */
export const saveSubmission = async (deps: Deps, saved: SavedForm, { ifMatch, values, draft }: { ifMatch: string | null; values: object; draft: boolean }) => {
  const { sourced, entry, session, key } = saved
  await readToChange(deps, saved)
  if (draft && !(await mayFinishLater(deps, sourced, session))) throw notFinishedLater()
  // All its answers are replaced, so only by who read the ones there are
  if (ifMatch === null || anyVersion(ifMatch)) throw preconditionRequired('Send the ETag the form was opened with in an If-Match header, not *')
  const before = await answeredFiles(deps, sourced, session)
  const body = { [sourced.creates.answers]: values, ...statusValue(sourced, draft) }
  await runWrite(deps, entry, session, { operation: 'update', key: decodeKeyText(entry, key), ifMatch, body }, { changes: Object.keys(body) })
  // The files their question no longer names; the cleanup deletes none a record still holds
  const given = values as Record<string, unknown>
  const gone = Object.entries(before).flatMap(([question, file]) => {
    const uri = (file as { uri?: string } | null)?.uri
    return uri === undefined || given[question] === uri ? [] : [uri]
  })
  await scheduleRemovedFiles(deps, deletesOf(deps, gone))
}
