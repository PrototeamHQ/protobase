import type { AppAddress, ResourceModel } from '@protobase/schema'
import { addressErrors } from '@protobase/schema/internal'
import type { FrameDestination } from '@protobase/frame/protocol'

/** Where a frame may send the page: an address of the app it can follow, or a web or mail link. */
export type FollowedDestination = { kind: 'address'; to: AppAddress } | { kind: 'href'; href: string }

const safeLink = /^(https?|mailto):/i

/**
 * The destination a frame asked for, as the app follows it, or `undefined` when it cannot be followed: an address the
 * models or pages do not have, one with `{{path}}`s (a frame fills its own values), or a link of another scheme, such
 * as `javascript:`, which would run in the app.
 */
export const followedDestination = (destination: FrameDestination, { models, pages }: { models: Record<string, ResourceModel>; pages: ReadonlySet<string> }): FollowedDestination | undefined => {
  if ('href' in destination) return safeLink.test(destination.href) ? { kind: 'href', href: destination.href } : undefined
  const to = destination.to as unknown as AppAddress
  const errors = addressErrors(to, { models, pages, placeholderError: (name) => `"{{${name}}}" is not filled in` })
  return errors.length === 0 ? { kind: 'address', to } : undefined
}
