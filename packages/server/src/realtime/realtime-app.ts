import type { UpgradeWebSocket } from 'hono/ws'
import type { Caller } from '../api-keys/resolve-caller'
import type { Deps } from '../deps'
import type { NoticeFeed } from '../live/notice-feed'
import { changeChecker } from './change-checker'
import { changeHub } from './change-hub'
import { channelAccess } from './channel-access'
import { filterCheck } from './filter-check'
import { databaseBroadcasts } from './database-broadcasts'
import type { Publication } from './broadcast-hub'
import type { RealtimeHubs } from './realtime-hubs'
import { realtimeRoutes } from './realtime-routes'

export type RealtimeAppOptions = {
  deps: Pick<Deps, 'db' | 'registry' | 'statementTimeoutMs'>
  /** The feed `/live` follows too, so a process reads the notices once for both. */
  feed: NoticeFeed
  upgradeWebSocket: UpgradeWebSocket
  caller: (request: Request) => Promise<Caller>
  report: (error: unknown) => void
  /** The process's hubs, of which the topics' are this API's. */
  hubs: RealtimeHubs
  /** Sends the broadcast API's broadcasts to the relay's channels of their topics too, in an app with the relay. */
  relayed?: (publications: readonly Publication[]) => Promise<void>
}

/**
 * `/api/sb/realtime/v1`: the `postgres_changes` of the live resources, each checked under the subscriber's role, claims and
 * the tables' RLS policies before it is sent, and broadcasts and presence between the channels on a topic, of this
 * process or, with `processes: 'many'`, of every process serving the app, on a
 * private channel as the policies on `realtime.messages` allow, and the broadcasts the database sends with
 * `realtime.send()`.
 */
export const realtimeApp = ({ deps, feed, upgradeWebSocket, caller, report, hubs, relayed }: RealtimeAppOptions) => {
  // A live view's change names no record, so it has no row to send.
  const live = deps.registry.entries.filter((entry) => entry.model.live && !entry.model.liveReads)
  const check = changeChecker({ db: deps.db, statementTimeoutMs: deps.statementTimeoutMs, report })
  const hub = changeHub({ feed, check, entry: (resource) => live.find((entry) => entry.name === resource), report })
  const checkFilters = filterCheck({ db: deps.db, statementTimeoutMs: deps.statementTimeoutMs })
  const access = channelAccess({ db: deps.db, statementTimeoutMs: deps.statementTimeoutMs })
  const { topics: { broadcasts, presences }, follow } = hubs
  const database = databaseBroadcasts({ db: deps.db, statementTimeoutMs: deps.statementTimeoutMs, broadcasts, report })
  const followed = {
    follow: () => {
      const unfollowRelay = follow()
      const unfollowDatabase = database.follow()
      return () => {
        unfollowDatabase()
        unfollowRelay()
      }
    },
  }
  return realtimeRoutes({ upgradeWebSocket, caller, live, hub, checkFilters, broadcasts, presences, database: followed, access, report, ...(relayed && { relayed }) })
}
