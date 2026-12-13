import { useQueryClient, type QueryCache } from '@tanstack/react-query'
import { useCallback, useContext, useEffect, useMemo, useSyncExternalStore } from 'react'
import { useRelay } from '../relay/relay-context'
import { FocusRefreshContext } from './focus-refresh'
import { liveRefresh } from './live-refresh'
import { isLiveList, readsResource } from './query-keys'
import { useFollowLive } from './use-follow-live'
import type { MetaData } from './meta-data'
import { sourceStatusOf } from './with-sources'

/**
 * The resources whose pages follow each query they show on a live topic of its own (`useLiveList`) over the relay: a
 * conversation's messages, and the reader's marks and the newest messages its sidebar shows, so none of them is
 * followed as a whole too.
 */
const ownQueryResources = (meta: MetaData) =>
  new Set(
    Object.values(meta.views).flatMap((view) => {
      const conversation = view.record && 'conversation' in view.record ? view.record.conversation : undefined
      const unreads = conversation?.unreads
      return conversation ? [conversation.resource, ...(unreads ? [unreads.resource, ...(unreads.latest ? [unreads.latest.resource] : [])] : [])] : []
    }),
  )

// The resources of `own` that a query of another kind open on the page reads, such as a list of messages beside a
// conversation's, which no live topic of its own keeps current, as text to compare.
const readElsewhere = (cache: QueryCache, own: ReadonlySet<string>) =>
  [...own]
    .filter((resource) => cache.findAll({ type: 'active', predicate: (query) => !isLiveList(query.queryKey) && readsResource(query.queryKey, new Set([resource])) }).length > 0)
    .sort()
    .join(',')

/**
 * Keeps what the page shows of the app's `.live()` resources current: hears which records change and reads again the
 * lists, records and counts of their resources. With the app's realtime relay, the resources it notices are heard of
 * from it by a signed-in person, only those of the channel an open conversation shows while one is open, and all of them read again once
 * after it reconnects or joins a channel the person was added to, such as a new direct message; the others over live
 * queries on the relay, or from `client.live` without it (`useFollowLive`); with the relay, those a conversation page
 * shows only over the live topics of its own queries (`ownQueryResources`), but while a query of another kind open on
 * the page reads one, which is then followed as a whole too. One live from others (`.live({ reads })`)
 * is read again on a poll with the relay, whose live queries follow tables only.
 */
export const useLiveUpdates = (meta: MetaData) => {
  const followLive = useFollowLive()
  const relay = useRelay()
  const queryClient = useQueryClient()
  const focusRefresh = useContext(FocusRefreshContext)
  // A visitor's ticket names no channels, so the notices of their records never reach them: they follow those too.
  const noticed = useMemo(() => (relay?.me !== undefined ? new Set(meta.relay?.resources ?? []) : new Set<string>()), [relay, meta.relay])
  const own = useMemo(() => (relay ? ownQueryResources(meta) : new Set<string>()), [relay, meta])
  const cache = queryClient.getQueryCache()
  const elsewhere = useSyncExternalStore(useCallback((changed: () => void) => cache.subscribe(changed), [cache]), () => readElsewhere(cache, own))
  const followed = useMemo(() => {
    const shown = new Set(elsewhere.split(','))
    return Object.values(meta.resources).filter((model) => model.live && !noticed.has(model.name) && (!own.has(model.name) || shown.has(model.name)) && !sourceStatusOf(meta, model.name))
  }, [meta, noticed, own, elsewhere])
  const live = useMemo(() => followed.filter((model) => !model.liveReads).map((model) => model.name).sort().join(','), [followed])
  const polled = useMemo(() => followed.filter((model) => model.liveReads).map((model) => model.name).sort().join(','), [followed])

  useEffect(() => {
    if (!relay || noticed.size === 0) return
    const refresh = liveRefresh(queryClient, () => focusRefresh?.paused() ?? false)
    const stopNotices = relay.store.onNotice((notice) => relay.store.shows(notice) && refresh.changed([notice.resource]))
    const stopResync = relay.store.onResync(() => refresh.changed(noticed))
    const stopJoined = relay.store.onJoined(() => refresh.changed(noticed))
    return () => {
      stopNotices()
      stopResync()
      stopJoined()
      refresh.stop()
    }
  }, [relay, noticed, queryClient, focusRefresh])

  useEffect(() => {
    if (!live && !polled) return
    const resources = live ? live.split(',') : []
    const others = polled ? polled.split(',') : []
    const refresh = liveRefresh(queryClient, () => focusRefresh?.paused() ?? false)
    const stop = followLive({ resources, polled: others, onChanges: (changes) => refresh.changed(changes.map((change) => change.resource)), onResync: () => refresh.changed([...resources, ...others]) })
    return () => {
      stop()
      refresh.stop()
    }
  }, [followLive, queryClient, focusRefresh, live, polled])
}
