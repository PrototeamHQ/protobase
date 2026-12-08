import type { Client, SourceRef } from '@protobase/client'
import type { ReaderTexts } from '@protobase/layout'

/** The source the app draws each resource from; `undefined` for one of the app's own. */
export const sourceOfResource = (sources: readonly SourceRef[]) => {
  const byResource = new Map(sources.flatMap((source) => source.resources.map((resource) => [resource, source] as const)))
  return (resource: string) => byResource.get(resource)
}

/**
 * The client of the API that serves each resource: a source's for a resource the app draws from it, `undefined` for one
 * of the app's own. Everything about such a resource goes there, its functions too: a flow's calls, a dialog's
 * function reads and an action's handler.
 */
export const sourceRouting = (sources: readonly SourceRef[], clientOf: (source: SourceRef) => Client) => {
  const sourceOf = sourceOfResource(sources)
  return (resource: string) => {
    const source = sourceOf(resource)
    return source && clientOf(source)
  }
}

/**
 * The texts each resource reads, by the rule `sourceRouting` sends its calls by: for a resource the app draws from a
 * source only that source's, `undefined` while it has none; for one of the app's own only `own`. Its pages, record
 * page, actions and the dialogs its flows open read them, so a key both have shows each side's own text.
 */
export const textsRouting = (sources: readonly SourceRef[], own: ReaderTexts | undefined, textsOf: (source: SourceRef) => ReaderTexts | undefined) => {
  const sourceOf = sourceOfResource(sources)
  return (resource: string) => {
    const source = sourceOf(resource)
    return source ? textsOf(source) : own
  }
}
