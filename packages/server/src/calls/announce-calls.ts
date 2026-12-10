import type { Db } from '@protobase/query'
import { callsChannelEvent } from '@protobase/schema/internal'
import type { ChannelSender } from '../channels/channel-sender'
import type { CallItem } from './call-reads'
import type { CallRecord } from './call-store'

/** The relay's side of announcing calls: `relayRuntime`'s `announceCalls`. */
export type AnnounceOnRelay = (db: Db, record: CallRecord, items: CallItem[]) => Promise<void>

/**
 * How the app tells a record's readers its calls changed, `{ items }` under the `calls` event: on the record's relay
 * channel in an app with the relay, whose pages join no record channel, else on the record's own channel.
 */
export const announceCalls =
  (relay: AnnounceOnRelay | undefined, channels: () => ChannelSender) =>
  (db: Db, record: CallRecord, items: CallItem[]): Promise<void> =>
    relay ? relay(db, record, items) : channels().broadcast({ resource: record.resource, key: record.key, event: callsChannelEvent, payload: { items } })
