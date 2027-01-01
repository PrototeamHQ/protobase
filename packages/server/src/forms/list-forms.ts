import type { Kysely } from 'kysely'
import { readRecordText, type FormAsked, type ListedForm, type ResolvedAccess } from '@protobase/schema'
import { recordLabel } from '../comments/record-label'
import type { Deps } from '../deps'
import { decodeKeyText } from '../key'
import { notFound } from '../problem'
import { readableRecord } from '../readable-record'
import { requestAccess } from '../request-access'
import { snapshotReadTransaction } from '../transactions'
import type { Session } from '../types'
import type { FormsRuntime } from './runtime'
import { formTools } from './sourced-form'

type FormPlaces = Pick<FormsRuntime, 'forms' | 'sources'>

/** The record `text` names, `<resource>/<key>`, with what to call it, for someone who may read it; `undefined` for anyone else. */
export const findAbout = async (deps: Deps, session: Session, text: string) => {
  const address = readRecordText(text)
  const found = address && (await readableRecord(deps.db, deps, session, address))
  return found && { ...address, label: recordLabel(found.access, deps.views, decodeKeyText(found.access.entry, address.key), found.record) }
}

/** `findAbout`, a `404` where it finds none. */
export const recordAbout = async (deps: Deps, session: Session, text: string) => {
  const record = await findAbout(deps, session, text)
  if (!record) throw notFound('There is no such record')
  return record
}

// Whether another form opens at the name one of source `index` is listed under: a template of the config, or a form of an
// earlier source, which `findSourcedForm` asks first
const isTaken = async (deps: Deps, trx: Kysely<any>, { forms, sources }: FormPlaces, index: number, asked: FormAsked) => {
  if (forms.has(asked.name)) return true
  for (const earlier of sources.slice(0, index)) if (await earlier.find(trx, asked, formTools(deps))) return true
  return false
}

/**
 * The forms of the database this person may fill in: those about records of the resource of `about`, or those about none.
 * One whose name opens another form is left out, so each entry opens the form it names.
 */
export const listForms = async (deps: Deps, { forms, sources }: FormPlaces, session: Session, about: string | undefined) => {
  const record = about === undefined ? undefined : await recordAbout(deps, session, about)
  const asked = { ...(session.tenant !== undefined && { tenant: session.tenant }), ...(record && { about: record.resource, key: record.key }), user: String(session.user.id) }
  const listed = await snapshotReadTransaction(deps.db, deps.statementTimeoutMs, async (trx) => {
    const found = []
    for (const [index, source] of sources.entries()) {
      for (const form of (await source.list?.(trx, asked)) ?? []) {
        if (!(await isTaken(deps, trx, { forms, sources }, index, { name: form.name, ...(form.draft ? { submission: form.draft.key } : record && { about: record.resource }) }))) found.push(form)
      }
    }
    return found
  })
  const operations = new Map<string, ResolvedAccess['operations']>()
  for (const resource of new Set(listed.map(({ creates }) => creates))) {
    const entry = deps.registry.find(resource)
    if (entry) operations.set(resource, (await requestAccess(deps, entry, session)).resolved.operations)
  }
  const may = ({ creates, draft }: ListedForm) => operations.get(creates)?.create && (!draft || operations.get(creates)?.read)
  return { ...(record && { about: record }), forms: listed.filter(may).map(({ name, title, draft }) => ({ name, title, ...(draft && { draft }) })) }
}
