import type { SourceRef } from '@protobase/client'
import type { AppAddress } from '@protobase/schema'

/**
 * What an address leads to that is not there from `source`, the source of the resource whose content holds it: a
 * resource the app does not draw from that source, or a page, which is the app's own. `undefined` when the address
 * stays in the source, or when the content is the app's own and `source` is `undefined`.
 */
export const outOfSource = (source: SourceRef | undefined, to: AppAddress) => {
  if (!source) return
  if (to.kind === 'page') return to.page
  return source.resources.includes(to.resource) ? undefined : to.resource
}
