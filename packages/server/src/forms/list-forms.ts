import { readRecordText, recordText, type ListedForm, type ResolvedAccess } from '@protobase/schema'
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

type FormPlaces = Pick<FormsRuntime, 'forms' | 'sources'>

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
export const listForms = async (deps: Deps, { forms, sources }: FormPlaces, session: Session, record: FormSubject | undefined) => {
  const asked = { ...(session.tenant !== undefined && { tenant: session.tenant }), ...(record && { about: record.resource, key: record.key }), user: String(session.user.id) }
  const lists = await snapshotReadTransaction(deps.db, deps.statementTimeoutMs, async (trx) => {
    const each: ListedForm[][] = []
    for (const source of sources) each.push((await source.list?.(trx, asked)) ?? [])
    return each
  })
  // A template of the config opens at its name instead, and a name of two sources opens neither
  const opens = (name: string, of: ListedForm[]) => !forms.has(name) && !lists.some((other) => other !== of && other.some((form) => form.name === name))
  const listed = lists.flatMap((list) => list.filter(({ name }) => opens(name, list)))
  const operations = new Map<string, ResolvedAccess['operations']>()
  for (const resource of new Set(listed.map(({ creates }) => creates))) {
    const entry = deps.registry.find(resource)
    if (entry) operations.set(resource, (await requestAccess(deps, entry, session)).resolved.operations)
  }
  // One begun about a record they no longer read would not open
  const readable = await readableRecords(deps.db, deps, session, listed.flatMap(({ draft }) => draft?.about ?? []))
  const mayGoOn = ({ creates, draft }: ListedForm) => !draft || (operations.get(creates)?.read && (draft.about ?? []).every((each) => readable.has(recordText(each))))
  const may = (form: ListedForm) => form.access === 'public' && !form.draft ? !record : operations.get(form.creates)?.create && mayGoOn(form)
  return { ...(record && { about: record }), forms: listed.filter(may).map(({ name, title, draft }) => ({ name, title, ...(draft && { draft: { key: draft.key, savedAt: draft.savedAt } }) })) }
}
