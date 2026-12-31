import type { Db } from '@protobase/query'
import type { EventActor } from '@protobase/schema'
import { applySettings } from '../transactions'
import type { Synced } from './synced'

/** Makes the rest of the transaction the sync's writes: history and events name the source, and `via` says that a sync wrote it. */
export const actAs = (trx: Db, { via }: Synced, changes: string) => {
  const actor: EventActor = { id: via, roles: [], via }
  return applySettings(trx, { [`${changes}.actor`]: JSON.stringify(actor) }, actor)
}
