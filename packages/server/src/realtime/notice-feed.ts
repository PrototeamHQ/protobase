import type { ResourceChange } from '../changes/resource-change'

/** One change of a live resource's record that `/api/sb/realtime/v1` hears of: its key, never its values; `at` is when it committed, ISO 8601. */
export type Notice = { resource: string; key: string; operation: ResourceChange['operation']; at: string }

/** Where a process hears of the changes it sends: protobase-changes in an app with the relay (`changesFeed`). */
export type NoticeFeed = {
  /** Calls `listener` with each batch of notices that comes in, in commit order, from now until `stop`. */
  subscribe: (listener: (notices: Notice[]) => void) => { stop: () => void }
}
