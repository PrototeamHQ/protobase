import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import { useContext, useMemo } from 'react'
import { useClient } from './api-provider'
import { MetaContext } from './meta-context'
import type { MetaData } from './meta-data'
import { keys } from './query-keys'
import { metaRefreshInterval } from './replica-refresh'
import { isRestored, ClientStartContext } from './start-cache/restored-state'
import { keepOnVersionChange } from './version-freeze'

/**
 * The resource and view models. Refetches on window focus with `If-None-Match`, so an unchanged
 * `/meta` costs a 304, and the cached object keeps its identity. Once the server runs another Protobase version than
 * the page started with, it keeps the `/meta` it has and stops reading it (see `keepOnVersionChange`). Below the app's
 * `MetaGate`, `data` holds the resources of its sources too, as every page of the app reads them. A `/meta` from the start
 * cache is replaced by the first one read, whatever its version. On a read replica it is read every 15 seconds too,
 * while the page is in view (see `metaRefreshInterval`), so a replication that stops shows without a reload.
 */
export const useMeta = (): UseQueryResult<MetaData> => {
  const client = useClient()
  const queryClient = useQueryClient()
  const merged = useContext(MetaContext)
  const startedAt = useContext(ClientStartContext)
  const query = useQuery({
    queryKey: keys.meta,
    staleTime: 0,
    refetchOnWindowFocus: 'always',
    refetchInterval: (current) => metaRefreshInterval(current.state.data),
    enabled: (current) => !current.state.data?.versionChange,
    queryFn: async (): Promise<MetaData> => {
      const previous = queryClient.getQueryData<MetaData>(keys.meta)
      const result = await client.meta(previous?.etag)
      if (result.status === 'unchanged') {
        if (!previous) throw new Error('The server answered 304 to a request without If-None-Match')
        return previous
      }
      // A cached `/meta` is from an earlier start, so the version this page started with is the first one it reads
      const state = queryClient.getQueryState(keys.meta)
      return keepOnVersionChange(state && isRestored(state, startedAt) ? undefined : previous, {
        etag: result.etag,
        appName: result.meta.appName,
        ...(result.meta.protobaseVersion && { protobaseVersion: result.meta.protobaseVersion }),
        ...(result.meta.appIcon && { appIcon: result.meta.appIcon }),
        resources: Object.fromEntries(result.meta.resources.map((model) => [model.name, model])),
        views: Object.fromEntries(result.meta.views.map((model) => [model.resource, model])),
        pages: Object.fromEntries((result.meta.pages ?? []).map((model) => [model.name, model])),
        dialogs: result.meta.dialogs ?? [],
        ...(result.meta.account && { account: result.meta.account }),
        permissions: result.meta.permissions ?? {},
        ...(result.meta.reader && { reader: result.meta.reader }),
        ...(result.meta.shell && { shell: result.meta.shell }),
        ...(result.meta.userMenu && { userMenu: result.meta.userMenu }),
        ...(result.meta.signIn && { signIn: Object.fromEntries(result.meta.signIn.map((entry) => [entry.resource, entry])) }),
        ...(result.meta.bottomBar && { bottomBar: result.meta.bottomBar }),
        ...(result.meta.assistant && { assistant: result.meta.assistant }),
        ...(result.meta.runtime && { runtime: result.meta.runtime }),
        ...(result.meta.errorReporting && { errorReporting: result.meta.errorReporting }),
        ...(result.meta.linkSchemes && { linkSchemes: result.meta.linkSchemes }),
        ...(result.meta.analytics && { analytics: result.meta.analytics }),
        ...(result.meta.maps && { maps: result.meta.maps }),
        ...(result.meta.notifications?.bell && { bell: true }),
        ...(result.meta.status && { status: true }),
        ...(result.meta.calls && { calls: true }),
        ...(result.meta.relay && { relay: result.meta.relay }),
        ...(result.meta.locale && { locale: result.meta.locale }),
        ...(result.meta.texts && { texts: result.meta.texts }),
        ...(result.meta.files && { files: result.meta.files }),
        ...(result.meta.documents && { documents: result.meta.documents }),
        ...(result.meta.frames && { frames: result.meta.frames }),
        ...(result.meta.deleteBlockers && { deleteBlockers: result.meta.deleteBlockers }),
        ...(result.meta.maxBatchOperations !== undefined && { maxBatchOperations: result.meta.maxBatchOperations }),
        ...(result.meta.plugins && { plugins: result.meta.plugins }),
        ...(result.meta.replica && { replica: result.meta.replica }),
        // The sources' own `/meta` is read below `MetaGate` (see `withSources`).
        ...(result.meta.sources && { sources: result.meta.sources.map((source) => ({ source, state: 'loading' as const })) }),
      })
    },
  })
  return useMemo(() => (merged && query.data ? ({ ...query, data: merged } as UseQueryResult<MetaData>) : query), [merged, query])
}
