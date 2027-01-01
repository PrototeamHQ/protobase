import type { SourceRef } from '@protobase/client'
import type { AppAddress } from '@protobase/schema'

/**
 * Whether an address leads out of `source`, the source of the resource whose content holds it: to a resource the app
 * does not draw from that source, or to a page or form, which is the app's own. Never for the app's own content, where `source`
 * is `undefined`.
 */
export const leadsOutOfSource = (source: SourceRef | undefined, to: AppAddress) => {
  if (!source) return false
  if (to.kind === 'page' || to.kind === 'form' || to.kind === 'home') return true
  return !source.resources.includes(to.resource)
}
