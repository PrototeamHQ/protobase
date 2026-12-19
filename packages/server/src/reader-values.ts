import type { ReaderValues } from '@protobase/schema'
import type { Session } from './types'

/**
 * What a filter's or a condition's `@user.<name>` reads, from the session alone: the person's key, absent for a
 * visitor, their roles, and the organization the request works in. A request never supplies these itself.
 */
export const readerOf = (session: Session): ReaderValues => ({
  ...(!session.anonymous && { id: session.user.id }),
  roles: session.user.roles,
  ...(session.organization && { organization_id: session.organization.id }),
})
