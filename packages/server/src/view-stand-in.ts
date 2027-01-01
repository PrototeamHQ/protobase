import type { ResourceModel, ViewModel } from '@protobase/schema'
import { navEntries, textPlaceholders } from '@protobase/schema/internal'

const docs = 'https://docs.protobase.net/reference/ui-config/#a-subset-of-a-resource-is-a-filtered-view'

// The one other resource whose record every record address of the view opens. A record that opens in one of several
// resources, or in one it names itself, is no subset of any.
const openedResource = (view: ViewModel) => {
  const opened = (view.recordOpens ?? []).flatMap((to) => (to.kind === 'record' && to.resource !== view.resource ? [to] : []))
  const [resource, ...others] = new Set(opened.map((to) => to.resource))
  if (resource === undefined || others.length > 0 || textPlaceholders(resource).length > 0) return
  const keyFields = new Set(opened.flatMap((to) => [to.key].flat()).flatMap((part) => textPlaceholders(String(part))))
  return { resource, keyFields }
}

// What makes the view's records stand for the record they open, rather than be records of their own that are read on
// its page, such as a message in its channel or a run on its workflow.
const standInReason = (view: ViewModel, model: ResourceModel, keyFields: ReadonlySet<string>) => {
  if (keyFields.size === model.primaryKey.length && model.primaryKey.every((name) => keyFields.has(name))) return 'they have the same key'
  // `titleFrom` draws a title of its own in place of the stored one, never that one
  const title = view.titleFrom ? undefined : view.title
  const lookup = title === undefined ? undefined : model.lookups?.[title]?.lookup ?? model.fields[title]?.lookup
  const namedBy = lookup && lookup.from === undefined ? lookup.via : title
  if (namedBy !== undefined && keyFields.has(namedBy)) return `their title "${title}" is that record's`
  if (navEntries(view).some(({ entry: { nav } }) => nav?.recent && !nav.hidden)) return 'the sidebar lists them under nav.recent'
  return
}

/**
 * Refuses a resource whose records stand for another's, such as a "My calls" of one row per participant that opens the
 * call: the other resource's filters, actions and links do not apply to them. Its subset is a filtered list of the
 * resource itself.
 */
export const standInErrors = (view: ViewModel, model: ResourceModel): string[] => {
  const opened = openedResource(view)
  const reason = opened && standInReason(view, model, opened.keyFields)
  if (!reason) return []
  return [`recordOpens: its records open "${opened.resource}" records and stand in for them, as ${reason}, so the filters, actions and links of "${opened.resource}" do not apply to them. List "${opened.resource}" itself with a filter instead: ${docs}`]
}
