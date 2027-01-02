import { readRecordText, recordText, type ListedForm } from '@protobase/schema'
import { readableTitle, recordLabel } from '../comments/record-label'
import type { Deps } from '../deps'
import { decodeKeyText } from '../key'
import { readableRecord, readableRecords } from '../readable-record'
import { requestAccess, type RequestAccess } from '../request-access'
import { snapshotReadTransaction } from '../transactions'
import type { Session } from '../types'
import type { FormsRuntime } from './runtime'

/** A record someone may read, with what to call it. */
export type FormSubject = NonNullable<Awaited<ReturnType<typeof findAbout>>>

type FormPlaces = Pick<FormsRuntime, 'forms' | 'source'>

// What its label is made of, beside its key
const titleFields = (access: RequestAccess, views: Deps['views']) => {
  const title = readableTitle(access, views)
  return title === undefined ? [] : [access.model.fields[title]!]
}

/** The record `text` names, `<resource>/<key>`, with what to call it, for someone who may read it; `undefined` for anyone else. */
export const findAbout = async (deps: Deps, session: Session, text: string) => {
  const address = readRecordText(text)
  const found = address && (await readableRecord(deps.db, deps, session, address, (access) => titleFields(access, deps.views)))
  return found && { ...address, label: recordLabel(found.access, deps.views, decodeKeyText(found.access.entry, address.key), found.record) }
}

/**
 * The forms of the database this person may fill in: those about `record`, one they may read, or those about none. A form
 * for anyone, which is about no record, is for them too, whatever they may create themselves.
 */
export const listForms = async (deps: Deps, { forms, source }: FormPlaces, session: Session, record: FormSubject | undefined) => {
  const asked = { ...(session.tenant !== undefined && { tenant: session.tenant }), ...(record && { about: record.resource, key: record.key }), user: String(session.user.id) }
  const found = (source?.list && (await snapshotReadTransaction(deps.db, deps.statementTimeoutMs, (trx) => source.list!(trx, asked)))) ?? []
  // A template of the config opens at its name instead
  const listed = found.filter(({ name }) => !forms.has(name))
  const accesses = new Map<string, RequestAccess>()
  for (const resource of new Set(listed.map(({ creates }) => creates))) {
    const entry = deps.registry.find(resource)
    if (entry) accesses.set(resource, await requestAccess(deps, entry, session))
  }
  // One they no longer read, with its answers and whether it was sent, or about a record they no longer read, would not open
  const neededFor = ({ creates, draft }: ListedForm) => (draft ? [{ resource: creates, key: draft.key }, ...(draft.about ?? [])] : [])
  const readable = await readableRecords(deps.db, deps, session, listed.flatMap(neededFor))
  const mayGoOn = (form: ListedForm, { model }: RequestAccess) =>
    neededFor(form).every((each) => readable.has(recordText(each))) && (form.draft?.fields ?? []).every((field) => Object.hasOwn(model.fields, field))
  const may = (form: ListedForm) => {
    if (form.access === 'public' && !form.draft) return !record
    const access = accesses.get(form.creates)
    return access !== undefined && access.resolved.operations.create && mayGoOn(form, access)
  }
  return { ...(record && { about: record }), forms: listed.filter(may).map(({ name, title, draft }) => ({ name, title, ...(draft && { draft: { key: draft.key, savedAt: draft.savedAt } }) })) }
}
