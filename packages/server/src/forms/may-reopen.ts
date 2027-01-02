import type { ListedForm, SourcedForm } from '@protobase/schema'
import type { Deps } from '../deps'
import type { Entry } from '../registry'
import { requestAccess, writableFields, type RequestAccess } from '../request-access'
import type { Session } from '../types'

type Kept = Pick<NonNullable<ListedForm['draft']>, 'answers' | 'status' | 'files'>

/** Where the record of a form keeps what it is opened again with. */
export const keptBy = ({ creates: { answers, status }, files }: Pick<SourcedForm, 'creates' | 'files'>): Kept => ({ answers, ...(status && { status: status.field }), ...(files && { files }) })

/** What a saved form is written with: its answers, by who may change them, and whether it is sent. */
export const savedAs = ({ answers, status }: Kept) => ({ changes: answers === undefined ? [] : [answers], ...(status !== undefined && { own: [status] }) })

const changes = (access: RequestAccess, { answers }: Kept) =>
  access.resolved.operations.update && (answers === undefined || writableFields(access, 'update').includes(answers))

/** Whether they may change its answers at all, as its record's rules say who changes which. */
export const changesAnswers = async (deps: Deps, entry: Entry, session: Session, kept: Kept) => changes(await requestAccess(deps, entry, session, savedAs(kept)), kept)

/**
 * Whether someone may open a saved form again, as far as their roles say it of every record: they have to read its answers,
 * its files and whether it was sent, and change the answers.
 */
export const mayReopen = async (deps: Deps, entry: Entry, session: Session, kept: Kept) => {
  const access = await requestAccess(deps, entry, session, savedAs(kept))
  const reads = (one: RequestAccess, fields: readonly (string | undefined)[]) => one.resolved.operations.read && fields.every((field) => field === undefined || Object.hasOwn(one.model.fields, field))
  if (!changes(access, kept) || !reads(access, [kept.answers, kept.status])) return false
  const files = kept.files && deps.registry.find(kept.files.resource)
  return !kept.files || (files !== undefined && reads(await requestAccess(deps, files, session), [kept.files.field]))
}
