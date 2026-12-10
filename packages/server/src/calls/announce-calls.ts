import type { Db } from '@protobase/query'
import { callsChannelEvent } from '@protobase/schema/internal'
import type { ChannelSender } from '../channels/channel-sender'
import type { CallItem } from './call-reads'
import type { CallRecord } from './call-store'

/** The relay's side of announcing calls: `relayRuntime`'s `announceCalls`, which sends no calls along. */
export type AnnounceOnRelay = (db: Db, record: CallRecord) => Promise<void>

/**
 * How the app tells a record's readers its calls changed, under the `calls` event: on the record's relay channel in an
 * app with the relay, whose pages join no record channel, without the calls, which its pages read again; else on the
 * record's own channel with them, `{ items }`, as only those who read the record join it.
 */
export const announceCalls =
  (relay: AnnounceOnRelay | undefined, channels: () => ChannelSender) =>
  (db: Db, record: CallRecord, items: CallItem[]): Promise<void> =>
    relay ? relay(db, record) : channels().broadcast({ resource: record.resource, key: record.key, event: callsChannelEvent, payload: { items } })
