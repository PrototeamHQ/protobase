import { recordText, type ListedForm, type RecordAddress, type SourcedForm } from '@protobase/schema'
import type { Deps } from '../deps'
import { readableRecords } from '../readable-record'
import type { Session } from '../types'

/** What a filled-in form is about, and the records that tell it, as its source gives them for a saved form and for a listed draft. */
type Linked = Pick<SourcedForm, 'about' | 'links'>

/**
 * The records each of these filled-in forms is about that this person may be told of: those whose link they may read, or
 * all of them where the app keeps no links. Whatever names a record of a filled-in form, or finds one by it, asks this.
 */
export const toldSubjects = async (deps: Deps, session: Session, filled: readonly Linked[]): Promise<RecordAddress[][]> => {
  const linkOf = ({ links }: Linked, subject: RecordAddress) => {
    const key = links?.keys[recordText(subject)]
    return links && key !== undefined ? { resource: links.resource, key } : undefined
  }
  const readable = await readableRecords(deps.db, deps, session, filled.flatMap((form) => (form.about ?? []).map((subject) => linkOf(form, subject)).filter((link) => link !== undefined)))
  return filled.map((form) => (form.about ?? []).filter((subject) => {
    if (!form.links) return true
    const link = linkOf(form, subject)
    return link !== undefined && readable.has(recordText(link))
  }))
}

/** These forms without the drafts that are not about `record` as far as this person may be told, so a list for a record tells no more than its drafts do once opened. */
export const withToldDrafts = async (deps: Deps, session: Session, forms: readonly ListedForm[], record: RecordAddress) => {
  const told = await toldSubjects(deps, session, forms.map(({ draft }) => draft ?? {}))
  return forms.filter(({ draft }, index) => !draft || told[index]!.some((each) => recordText(each) === recordText(record)))
}
