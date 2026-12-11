import type { UpgradeWebSocket } from 'hono/ws'
import type { Caller } from '../api-keys/resolve-caller'
import type { Deps } from '../deps'
import type { Entry } from '../registry'
import { changeChecker } from './change-checker'
import { changeHub } from './change-hub'
import { channelAccess } from './channel-access'
import { filterCheck } from './filter-check'
import { databaseBroadcasts } from './database-broadcasts'
import type { NoticeFeed } from './notice-feed'
import type { RealtimeHubs } from './realtime-hubs'
import { realtimeRoutes } from './realtime-routes'

export type RealtimeAppOptions = {
  deps: Pick<Deps, 'db' | 'registry' | 'statementTimeoutMs'>
  /** Where the live resources' changes come from: without it, a channel's `postgres_changes` are refused. */
  feed?: NoticeFeed
  upgradeWebSocket: UpgradeWebSocket
  caller: (request: Request) => Promise<Caller>
  report: (error: unknown) => void
  /** The process's hubs, of which the topics' are this API's. */
  hubs: RealtimeHubs
}

/** The live resources whose changes `/api/sb/realtime/v1` sends: a live view's change names no record, so it has no row to send. */
export const realtimeLive = (entries: readonly Entry[]) => entries.filter((entry) => entry.model.live && !entry.model.liveReads)

/**
 * `/api/sb/realtime/v1`: the `postgres_changes` of the live resources, as `feed` hears of them, each checked under the
 * subscriber's role, claims and the tables' RLS policies before it is sent, and broadcasts and presence between the channels on a topic, of this
 * process or, with `processes: 'many'`, of every process serving the app, on a
 * private channel as the policies on `realtime.messages` allow, and the broadcasts the database sends with
 * `realtime.send()`.
 */
export const realtimeApp = ({ deps, feed, upgradeWebSocket, caller, report, hubs }: RealtimeAppOptions) => {
  const live = feed ? realtimeLive(deps.registry.entries) : []
  const check = changeChecker({ db: deps.db, statementTimeoutMs: deps.statementTimeoutMs, report })
  // Without a feed, no resource is live here, so no channel binds a change and the hub never subscribes.
  const unfed: NoticeFeed = {
    subscribe: () => {
      throw new Error('A channel bound postgres_changes of an app without a feed of changes')
    },
  }
  const hub = changeHub({ feed: feed ?? unfed, check, entry: (resource) => live.find((entry) => entry.name === resource), report })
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
  return realtimeRoutes({ upgradeWebSocket, caller, live, hub, checkFilters, broadcasts, presences, database: followed, access, report })
}
