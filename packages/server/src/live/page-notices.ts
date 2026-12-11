import type { Db } from '@protobase/query'
import { peopleEvents, type PeopleEvent } from '@protobase/schema/internal'

/** The relay's side of telling people: `relayRuntime`'s `tellPeople`. */
export type TellPeople = (db: Db, userIds: readonly string[], event: PeopleEvent) => Promise<void>

/**
 * How the app tells these users' open pages that their access (`refresh`) or the calls ringing them (`rings`) changed:
 * on the relay's `people` channel. Without the relay it tells them nothing, and pages read again on their poll.
 */
export const pageNotices = (relay: TellPeople | undefined) => ({
  refresh: async (db: Db, userIds: readonly string[]) => {
    if (!relay) return
    await relay(db, userIds, peopleEvents.refresh)
  },
  rings: async (db: Db, userIds: readonly string[]) => {
    if (!relay) return
    await relay(db, userIds, peopleEvents.rings)
  },
})
