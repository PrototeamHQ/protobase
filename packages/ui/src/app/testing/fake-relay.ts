import type { Client, LiveChange, RelayLiveHandlers, RelayQueryOptions } from '@protobase/client'
import type { PresenceFields } from '../../relay/follow-presence'

type QueryFollower = Omit<RelayQueryOptions, 'relay'>

/**
 * A relay for stories that never connects: its live queries hear the changes a play pushes with `push`, as if another
 * person made them, and its socket does nothing else. A list that follows its own query joins with the token a live read
 * of the fake API gave (`token`), which names the read's resource; a change to that resource makes it stale, so the
 * list reads its query again, as it does with a change it cannot apply from the rows. `meta` is its part of `/meta`,
 * which turns the relay on for the page, with `noticed`, the resources whose channels' notices tell a member of their
 * changes, and `presence`, the resource and fields the page reads people's presence from.
 */
export const fakeRelay = ({ noticed = [], presence }: { noticed?: string[]; presence?: PresenceFields } = {}) => {
  const followers = new Set<RelayLiveHandlers>()
  const queries = new Set<QueryFollower>()
  let reads = 0
  const relay = {
    follow: () => () => {},
    live: (handlers: RelayLiveHandlers) => {
      followers.add(handlers)
      return () => void followers.delete(handlers)
    },
    query: (follower: QueryFollower) => {
      queries.add(follower)
      return () => void queries.delete(follower)
    },
    join: () => () => {},
    joined: () => false,
    view: () => {},
    send: async () => {},
    direct: async () => {},
    presence: () => {},
    reconnect: () => {},
    status: () => 'connecting' as const,
  } as unknown as Client['relay']
  return {
    relay,
    meta: { resources: noticed, ...(presence && { presence }) },
    /** A new live token of a read of `resource`, as each read of the server gives one. */
    token: (resource: string) => `fake:${resource}:${++reads}`,
    push: (changes: LiveChange[]) => {
      for (const follower of [...followers]) follower.onChanges(changes)
      const changed = new Set(changes.map((change) => change.resource))
      for (const query of [...queries]) if (changed.has(query.token.split(':')[1]!)) query.onStale()
    },
  }
}

export type FakeRelay = ReturnType<typeof fakeRelay>
