import type { ListedForm } from '@protobase/schema'
import { recordAddressText } from '@protobase/schema/internal'
import type { Deps } from '../deps'
import { decodeKeyText } from '../key'
import { readableRecords } from '../readable-record'
import { requestAccess } from '../request-access'
import { rowPermissions } from '../row-permissions'
import type { Session } from '../types'
import { mayReopen } from './may-reopen'

type Draft = NonNullable<ListedForm['draft']>

/** The drafts among these forms that open for this person, as their form's page decides it for one: a few reads per resource, however many there are. */
export const openableDrafts = async (deps: Deps, session: Session, forms: readonly ListedForm[]) => {
  const begun = forms.flatMap(({ creates, draft }) => (draft ? [{ creates, draft, needs: [{ resource: creates, key: draft.key }, ...(draft.about ?? [])] }] : []))
  const readable = await readableRecords(deps.db, deps, session, begun.flatMap(({ needs }) => needs))
  const openable = new Set<Draft>()
  for (const resource of new Set(begun.map(({ creates }) => creates))) {
    const entry = deps.registry.find(resource)
    const drafts = begun.filter(({ creates, needs }) => creates === resource && needs.every((each) => readable.has(recordAddressText(each)))).map(({ draft }) => draft)
    if (!entry || drafts.length === 0) continue
    const keys = drafts.map(({ key }) => Object.fromEntries(decodeKeyText(entry, key).map((part, index) => [entry.model.primaryKey[index]!, part])))
    const permissions = await rowPermissions(deps.db, await requestAccess(deps, entry, session), keys)
    // The same for every draft that keeps its answers in the same fields
    const allowed = new Map<string, boolean>()
    for (const [index, draft] of drafts.entries()) {
      const kept = JSON.stringify([draft.answers, draft.status, draft.files])
      if (!allowed.has(kept)) allowed.set(kept, await mayReopen(deps, entry, session, draft))
      if (permissions[index]!.update && allowed.get(kept)) openable.add(draft)
    }
  }
  return openable
}
