import { callsChannelEvent } from '@protobase/schema/internal'
import { channelName } from './change-commands'
import type { PublishCommand } from './relay-commands'
import { hasMembers, type RelayModels } from './relay-models'

/**
 * The publish that tells the pages on a record's relay channel its calls changed; `id` is its own, so the relay sends it
 * once. It carries no calls: a channel's members need not read its record, so the pages read the calls again through
 * the record's calls endpoint, which checks that they do. Only a channel resource with members has one: visitors join
 * an open channel, and a record's calls are for those signed in.
 */
export const callsCommands = (models: RelayModels, id: string, record: { resource: string; key: string }): PublishCommand[] => {
  if (!hasMembers(models.channels.get(record.resource))) return []
  const channel = channelName(record.resource, record.key)
  return [{ kind: 'publish', id: `${id}:${channel}`, channel, event: callsChannelEvent, payload: {} }]
}
