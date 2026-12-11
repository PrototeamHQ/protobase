import type { Deps } from '../deps'
import { broadcastHub } from './broadcast-hub'
import { presenceHub } from './presence-hub'
import { relayed, type RealtimeOptions } from './relay/realtime-options'
import { relayedHubs } from './relay/relayed-hubs'

/**
 * The broadcast and presence hubs of a process's record channels of `/api/channels`. With `processes: 'many'` they go
 * through the relay, which `follow` reads while a socket is open.
 */
export const realtimeHubs = (deps: Pick<Deps, 'db' | 'statementTimeoutMs'>, options: RealtimeOptions | undefined, report: (error: unknown) => void) => {
  if (relayed(options)) return relayedHubs({ db: deps.db, statementTimeoutMs: deps.statementTimeoutMs, report })
  return { records: { broadcasts: broadcastHub(), presences: presenceHub() }, follow: () => () => {} }
}

export type RealtimeHubs = ReturnType<typeof realtimeHubs>
