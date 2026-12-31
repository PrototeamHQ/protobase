import type { Db } from '@protobase/query'
import type { EventActor } from '@protobase/schema'
import { applySettings } from '../transactions'
import type { People } from './people'
import type { Synced } from './synced'

/**
 * Makes the rest of the transaction the sync's writes: history and events name the source, or the user whose change it
 * is, and `via` says that a sync wrote it, so it is never sent back.
 */
export const actAs = (trx: Db, { via }: Synced, changes: string, userId = via) => {
  const actor: EventActor = { id: userId, roles: [], via }
  return applySettings(trx, { [`${changes}.actor`]: JSON.stringify(actor) }, actor)
}

/** The rows by the app's user who changed them in the source, those of nobody known here together. */
export const byUser = <Row extends { person?: string }>(rows: readonly Row[], { userOf }: People) => {
  const groups = new Map<string | undefined, Row[]>()
  for (const row of rows) {
    const userId = row.person === undefined ? undefined : userOf.get(row.person)
    groups.set(userId, [...(groups.get(userId) ?? []), row])
  }
  return groups
}
