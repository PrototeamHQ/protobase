import type { Db } from '@protobase/query'
import { callsChannelEvent } from '@protobase/schema/internal'
import type { ChannelSender } from '../channels/channel-sender'
import type { CallItem } from './call-reads'
import type { CallRecord } from './call-store'

/**
 * The relay's side of announcing calls: `relayRuntime`'s, which sends no calls along, for a record of `resources`, the
 * channel resources with members, which `/meta` names for pages too.
 */
export type CallsOnRelay = { resources: ReadonlySet<string>; announce: (db: Db, record: CallRecord) => Promise<void> }

/**
 * How the app tells a record's readers its calls changed, under the `calls` event: on the record's relay channel when
 * the relay carries its resource's calls, as their pages join no record channel, without the calls, which they read
 * again; else on the record's own channel with them, `{ items }`, as only those who read the record join it.
 */
export const announceCalls =
  (relay: CallsOnRelay | undefined, channels: () => ChannelSender) =>
  (db: Db, record: CallRecord, items: CallItem[]): Promise<void> =>
    relay?.resources.has(record.resource) ? relay.announce(db, record) : channels().broadcast({ resource: record.resource, key: record.key, event: callsChannelEvent, payload: { items } })
