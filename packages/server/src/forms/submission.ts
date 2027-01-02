import { recordText } from '@protobase/schema'
import type { Deps } from '../deps'
import { anyVersion } from '../etag'
import { deletesOf } from '../files/attach'
import { decodeKeyText } from '../key'
import { listRecords } from '../list-service'
import { forbidden, notFound, preconditionRequired } from '../problem'
import { readRecord } from '../read-service'
import { readableRecords } from '../readable-record'
import type { Entry } from '../registry'
import { requestAccess, writableFields } from '../request-access'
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

// What a saved form is written with: its answers, by who may change them, and whether it is sent
const savedAs = ({ creates: { answers, status } }: Sourced) => ({ changes: [answers], ...(status && { own: [status.field] }) })

// Whether they may change its answers at all, as its record's rules say who changes which
const changesAnswers = async (deps: Deps, sourced: Sourced, entry: Entry, session: Session) => {
  const access = await requestAccess(deps, entry, session, savedAs(sourced))
  return access.resolved.operations.update && writableFields(access, 'update').includes(sourced.creates.answers)
}

/** Whether someone may save a form unfinished: to go on with it they have to read it back, its photos and signatures too, and change it. */
export const mayFinishLater = async (deps: Deps, sourced: Sourced, session: Session) => {
  const { creates, files, reopens } = sourced
  const made = deps.registry.find(creates.resource)
  if (!creates.status || !reopens || !made || !(await changesAnswers(deps, sourced, made, session))) return false
  const reads = async (resource: string, ...fields: string[]) => {
    const entry = deps.registry.find(resource)
    const access = entry && (await requestAccess(deps, entry, session))
    return access !== undefined && access.resolved.operations.read && fields.every((field) => Object.hasOwn(access.model.fields, field))
  }
  return (await reads(creates.resource, creates.answers, creates.status.field)) && (!files || (await reads(files.resource, files.field)))
}

// The records it is about. A source that leaves them out would let anyone past the check below
const subjectsOf = ({ about, creates }: Sourced) => {
  if (creates.about !== undefined && !about) throw new Error(`The form source that makes "${creates.resource}" has to say what a filled-in form is about`)
  return about ?? []
}

export const notFinishedLater = () => forbidden('access-denied', 'You may not finish this form later, as you may not open it again')

// Its record as it is, for someone who may change it and read every record it is about, as one who fills in a new form
// must. Opening it, saving or signing it and adding a file to it all start here
const readToChange = async (deps: Deps, { sourced, entry, session, key }: SavedForm) => {
  const read = await readRecord(deps, entry, session, decodeKeyText(entry, key))
  const subjects = subjectsOf(sourced)
  const readable = await readableRecords(deps.db, deps, session, subjects)
  if (!subjects.every((each) => readable.has(recordText(each)))) throw notFound('There is no such record')
  if (!read.permissions.update || !(await changesAnswers(deps, sourced, entry, session))) throw forbidden('access-denied', 'You may not change this form')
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
  // The files their question no longer names. Set down before the save, so one that cannot be fails with nothing saved,
  // and the cleanup deletes none a record still holds, such as those of a save that is refused
  const given = values as Record<string, unknown>
  const gone = Object.entries(before).flatMap(([question, file]) => {
    const uri = (file as { uri?: string } | null)?.uri
    return uri === undefined || given[question] === uri ? [] : [uri]
  })
  if (gone.length > 0) await deps.files?.schedule.add(deletesOf(deps, gone))
  const body = { [sourced.creates.answers]: values, ...statusValue(sourced, draft) }
  await runWrite(deps, entry, session, { operation: 'update', key: decodeKeyText(entry, key), ifMatch, body }, savedAs(sourced))
}
