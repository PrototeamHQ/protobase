import type { Client, LiveChange, RelayLiveHandlers } from '@protobase/client'

/**
 * A relay for stories that never connects: its live queries hear the changes a play pushes with `push`, as if another
 * person made them, and its socket does nothing else. `meta` is its part of `/meta`, which turns the relay on for the page.
 */
export const fakeRelay = () => {
  const followers = new Set<RelayLiveHandlers>()
  const relay = {
    follow: () => () => {},
    live: (handlers: RelayLiveHandlers) => {
      followers.add(handlers)
      return () => void followers.delete(handlers)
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
    meta: { resources: [] as string[] },
    push: (changes: LiveChange[]) => {
      for (const follower of [...followers]) follower.onChanges(changes)
    },
  }
}

export type FakeRelay = ReturnType<typeof fakeRelay>
