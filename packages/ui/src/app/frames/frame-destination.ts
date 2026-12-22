import type { AppAddress, ResourceModel } from '@protobase/schema'
import { addressErrors } from '@protobase/schema/internal'
import type { FrameDestination } from '@protobase/frame/protocol'

/** Where a frame may send the page: an address of the app it can follow, or a web or mail link. */
export type FollowedDestination = { kind: 'address'; to: AppAddress } | { kind: 'href'; href: string }

// A frame's script gives what it likes where an address holds texts: a year as a number or no resource is read as text,
// and an object is none (`holdsObject`)
const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null
const text = (value: unknown) => (typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value))
const textsOf = (values: object) => Object.fromEntries(Object.entries(values).flatMap(([name, value]) => (value === null || value === undefined ? [] : [[name, text(value)]])))
const textParts = new Set(['resource', 'page', 'tab', 'run', 'panel', 'filter', 'orderBy'])
const holdsObject = (to: Record<string, unknown>) => Object.entries(to).some(([name, value]) => (textParts.has(name) && isObject(value)) || ((name === 'params' || name === 'values') && isObject(value) && Object.values(value).some(isObject)))
const withTexts = (to: { kind: string } & Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries({ ...(to.kind !== 'page' && to.kind !== 'home' && { resource: '' }), ...to })
      .filter(([, value]) => value !== null && value !== undefined)
      .map(([name, value]) => [name, textParts.has(name) ? text(value) : (name === 'params' || name === 'values') && isObject(value) ? textsOf(value) : value]),
  )

const safeLink = /^(https?|mailto):/i

/**
 * The destination a frame asked for, as the app follows it, or `undefined` when it cannot be followed: an address the
 * models or pages do not have, one with `{{path}}`s (a frame fills its own values), or a link of another scheme, such
 * as `javascript:`, which would run in the app.
 */
export const followedDestination = (destination: FrameDestination, { models, pages }: { models: Record<string, ResourceModel>; pages: ReadonlySet<string> }): FollowedDestination | undefined => {
  if ('href' in destination) return safeLink.test(destination.href) ? { kind: 'href', href: destination.href } : undefined
  if (holdsObject(destination.to)) return
  const to = withTexts(destination.to) as unknown as AppAddress
  const errors = addressErrors(to, { models, pages, placeholderError: (name) => `"{{${name}}}" is not filled in` })
  return errors.length === 0 ? { kind: 'address', to } : undefined
}
