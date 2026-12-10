import type { Client, RecordCall } from '@protobase/client'
import { callsChannelEvent } from '@protobase/schema/internal'
import type { RelayContextValue } from '../relay/relay-context'

/** What following a record's calls does with what it hears: takes the calls the server sent, or reads them again. */
export type CallsFollower = { set: (items: RecordCall[]) => void; reread: () => void }

/** Which channel carries a record's calls to the page: `app` says the app has a relay, `context` is the page's, undefined for a visitor. */
export type CallsTransport = { app: boolean; context: RelayContextValue | undefined }

// The record's own channel, on the one socket the page shares for every channel it holds. Read again whenever the
// channel joins, as after a lost connection.
const overRecordChannel = (client: Client, resource: string, key: string, follower: CallsFollower) => {
  const channel = client.channel(resource, key)
  // Only the server's own message: anyone on the channel can broadcast under the same event.
  const offCalls = channel.on(callsChannelEvent, (message) => message.server && follower.set((message.payload as { items: RecordCall[] }).items))
  const offStatus = channel.onStatus((status) => status.state === 'joined' && follower.reread())
  return () => {
    offCalls()
    offStatus()
    channel.leave()
  }
}

// The record's channel of the relay, `<resource>/<key>`, joined while followed; only the app publishes there. Read again
// after the socket was down, or once the person was added to the channel.
const overRelay = ({ relay, store }: RelayContextValue, channel: string, follower: CallsFollower) => {
  const leave = relay.join(channel)
  const offCalls = store.onPublished((published) => published.channel === channel && published.event === callsChannelEvent && follower.set((published.payload as { items: RecordCall[] }).items))
  const offResync = store.onResync(follower.reread)
  const offJoined = store.onJoined((joined) => joined === channel && follower.reread())
  return () => {
    offCalls()
    offResync()
    offJoined()
    leave()
  }
}

/**
 * Follows a record's calls until the returned function is called: over the realtime relay in an app with one, which
 * never joins the record's own channel, so not at all for a visitor there; over the record's own channel otherwise.
 */
export const followRecordCalls = (client: Client, transport: CallsTransport, resource: string, key: string, follower: CallsFollower) => {
  if (!transport.app) return overRecordChannel(client, resource, key, follower)
  if (!transport.context) return () => {}
  return overRelay(transport.context, `${resource}/${key}`, follower)
}
