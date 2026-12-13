import type { Client } from '@protobase/client'
import { callsChannelEvent } from '@protobase/schema/internal'
import type { RelayContextValue } from '../relay/relay-context'

/** What following a record's calls does as it hears they changed: reads them again, through the record's calls endpoint. */
export type CallsFollower = { reread: () => void }

/**
 * Which channel carries a record's calls to the page: `relay` says the app's relay carries its resource's calls, as
 * `/meta` names, `context` is the page's relay, undefined for a visitor.
 */
export type CallsTransport = { relay: boolean; context: RelayContextValue | undefined }

// The record's own channel, on the one socket the page shares for every channel it holds. The server says there that
// the calls changed, without them, as a visitor joins a public record's channel yet reads no calls: the calls endpoint
// checks that. Read again too whenever the channel joins, as after a lost connection.
const overRecordChannel = (client: Client, resource: string, key: string, follower: CallsFollower) => {
  const channel = client.channel(resource, key)
  // Only the server's own message: anyone on the channel can broadcast under the same event.
  const offCalls = channel.on(callsChannelEvent, (message) => message.server && follower.reread())
  const offStatus = channel.onStatus((status) => status.state === 'joined' && follower.reread())
  return () => {
    offCalls()
    offStatus()
    channel.leave()
  }
}

// The record's channel of the relay, `<resource>/<key>`, joined while followed. Only the app publishes there, and with no
// calls, as a channel's members need not read its record: the calls are read again through the record's calls
// endpoint, which checks that they do, as they are each time the socket joins the channel, after a reconnect too.
const overRelay = ({ relay, store }: RelayContextValue, channel: string, follower: CallsFollower) => {
  const leave = relay.join(channel, follower.reread)
  const offCalls = store.onPublished((published) => published.channel === channel && published.event === callsChannelEvent && follower.reread())
  return () => {
    offCalls()
    leave()
  }
}

/**
 * Follows a record's calls until the returned function is called: over the realtime relay when it carries the record's
 * resource's calls, which never joins the record's own channel, so not at all for a visitor there; over the record's
 * own channel otherwise, a resource the relay has no channel with members of included.
 */
export const followRecordCalls = (client: Client, transport: CallsTransport, resource: string, key: string, follower: CallsFollower) => {
  if (!transport.relay) return overRecordChannel(client, resource, key, follower)
  if (!transport.context) return () => {}
  return overRelay(transport.context, `${resource}/${key}`, follower)
}
