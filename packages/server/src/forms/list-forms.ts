import type { Kysely } from 'kysely'
import { readRecordText, recordText, type FormAsked, type FormSource, type ListedForm, type ResolvedAccess } from '@protobase/schema'
import { recordLabel } from '../comments/record-label'
import type { Deps } from '../deps'
import { decodeKeyText } from '../key'
import { readableRecord, readableRecords } from '../readable-record'
import { requestAccess } from '../request-access'
import { snapshotReadTransaction } from '../transactions'
import type { Session } from '../types'
import type { FormsRuntime } from './runtime'
import { formTools } from './sourced-form'

/** A record someone may read, with what to call it. */
export type FormSubject = NonNullable<Awaited<ReturnType<typeof findAbout>>>

type FormPlaces = Pick<FormsRuntime, 'forms' | 'sources'>

/** The record `text` names, `<resource>/<key>`, with what to call it, for someone who may read it; `undefined` for anyone else. */
export const findAbout = async (deps: Deps, session: Session, text: string) => {
  const address = readRecordText(text)
  const found = address && (await readableRecord(deps.db, deps, session, address))
  return found && { ...address, label: recordLabel(found.access, deps.views, decodeKeyText(found.access.entry, address.key), found.record) }
}

// Those of `asked` that open a form of `source`, in one query where it has one for them
const opensIn = async (deps: Pick<Deps, 'files'>, trx: Kysely<any>, source: FormSource, asked: readonly FormAsked[]) => {
  if (source.opens) return source.opens(trx, asked)
  const open: FormAsked[] = []
  for (const each of asked) if (await source.find(trx, each, formTools(deps))) open.push(each)
  return open
}

// An address by what it says, as a source may answer with objects of its own
export const addressOf = ({ name, version, submission, about }: FormAsked) => JSON.stringify([name, version, submission, about])

// Which of the addresses forms of source `index` are listed under open another form: a template of the config, or a form of an
// earlier source, which `findSourcedForm` asks first
export const takenOf = async (deps: Pick<Deps, 'files'>, trx: Kysely<any>, { forms, sources }: FormPlaces, index: number, asked: readonly FormAsked[]) => {
  const taken = new Set(asked.filter(({ name }) => forms.has(name)).map(addressOf))
  for (const earlier of sources.slice(0, index)) {
    const open = asked.filter((each) => !taken.has(addressOf(each)))
    if (open.length > 0) for (const each of await opensIn(deps, trx, earlier, open)) taken.add(addressOf(each))
  }
  return taken
}

/**
 * The forms of the database this person may fill in: those about `record`, one they may read, or those about none.
 * One whose name opens another form is left out, so each entry opens the form it names.
 */
export const listForms = async (deps: Deps, { forms, sources }: FormPlaces, session: Session, record: FormSubject | undefined) => {
  const asked = { ...(session.tenant !== undefined && { tenant: session.tenant }), ...(record && { about: record.resource, key: record.key }), user: String(session.user.id) }
  const listed = await snapshotReadTransaction(deps.db, deps.statementTimeoutMs, async (trx) => {
    const found = []
    for (const [index, source] of sources.entries()) {
      const listed = (await source.list?.(trx, asked)) ?? []
      const places = listed.map(({ name, draft }) => ({ name, ...(draft ? { submission: draft.key } : record && { about: record.resource }) }))
      const taken = await takenOf(deps, trx, { forms, sources }, index, places)
      found.push(...listed.filter((_, at) => !taken.has(addressOf(places[at]!))))
    }
    return found
  })
  const operations = new Map<string, ResolvedAccess['operations']>()
  for (const resource of new Set(listed.map(({ creates }) => creates))) {
    const entry = deps.registry.find(resource)
    if (entry) operations.set(resource, (await requestAccess(deps, entry, session)).resolved.operations)
  }
  // One begun about a record they no longer read would not open
  const readable = await readableRecords(deps.db, deps, session, listed.flatMap(({ draft }) => draft?.about ?? []))
  const mayGoOn = ({ creates, draft }: ListedForm) => !draft || (operations.get(creates)?.read && (draft.about ?? []).every((each) => readable.has(recordText(each))))
  const may = (form: ListedForm) => operations.get(form.creates)?.create && mayGoOn(form)
  return { ...(record && { about: record }), forms: listed.filter(may).map(({ name, title, draft }) => ({ name, title, ...(draft && { draft: { key: draft.key, savedAt: draft.savedAt } }) })) }
}
