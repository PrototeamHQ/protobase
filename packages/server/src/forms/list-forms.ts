import type { ListedForm, ResolvedAccess } from '@protobase/schema'
import { readRecordText } from '@protobase/schema/internal'
import { readableTitle, recordLabel } from '../comments/record-label'
import type { Deps } from '../deps'
import { decodeKeyText } from '../key'
import { readableRecord } from '../readable-record'
import { requestAccess, type RequestAccess } from '../request-access'
import { snapshotReadTransaction } from '../transactions'
import type { Session } from '../types'
import { openableDrafts } from './openable-drafts'
import type { FormsRuntime } from './runtime'
import { withToldDrafts } from './told-subjects'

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
  const named = found.filter(({ name }) => !forms.has(name))
  const listed = record ? await withToldDrafts(deps, session, named, record) : named
  const operations = new Map<string, ResolvedAccess['operations']>()
  for (const resource of new Set(listed.map(({ creates }) => creates))) {
    const entry = deps.registry.find(resource)
    if (entry) operations.set(resource, (await requestAccess(deps, entry, session)).resolved.operations)
  }
  const openable = await openableDrafts(deps, session, listed)
  const may = (form: ListedForm) => {
    if (form.access === 'public' && !form.draft) return !record
    return operations.get(form.creates)?.create && (!form.draft || openable.has(form.draft))
  }
  return { ...(record && { about: record }), forms: listed.filter(may).map(({ name, title, draft }) => ({ name, title, ...(draft && { draft: { key: draft.key, savedAt: draft.savedAt } }) })) }
}
