import type { Client, SourceRef } from '@protobase/client'

/**
 * The client of the API that serves each resource: a source's for a resource the app draws from it, `undefined` for one
 * of the app's own. Everything about such a resource goes there, its functions too: a flow's calls, a dialog's
 * function reads and an action's handler.
 */
export const sourceRouting = (sources: readonly SourceRef[], clientOf: (source: SourceRef) => Client) => {
  const byResource = new Map(sources.flatMap((source) => source.resources.map((resource) => [resource, source] as const)))
  return (resource: string) => {
    const source = byResource.get(resource)
    return source && clientOf(source)
  }
}
