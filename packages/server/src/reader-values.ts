import type { ReaderValues } from '@protobase/schema'
import { sessionFactsOf, type SessionFact } from './shell/session-facts'
import type { Session } from './types'

/**
 * What a filter's or a condition's `@user.<name>` reads, from the session alone: the person's key, absent for a
 * visitor, their roles, and the organization the request works in; with `facts`, what a condition's `@session.<name>`
 * reads, worked out from the session. A request never supplies these itself.
 */
export const readerOf = (session: Session, facts: Readonly<Record<string, SessionFact>> = {}): ReaderValues => {
  const known = sessionFactsOf(session, facts)
  return {
    ...(!session.anonymous && { id: session.user.id }),
    roles: session.user.roles,
    ...(session.organization && { organization_id: session.organization.id }),
    ...(Object.keys(known).length > 0 && { facts: known }),
  }
}
