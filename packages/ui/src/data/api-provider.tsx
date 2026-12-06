import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createClient, type Client, type ClientOptions, type SourceRef } from '@protobase/client'
import { createFocusRefresh, FocusRefreshContext, listenToWindowFocus } from './focus-refresh'
import type { MetaData } from './meta-data'
import { keys } from './query-keys'
import type { QueryPersistence } from './start-cache/query-persistence'
import { ClientStartContext, keepCachedOnFailure } from './start-cache/restored-state'

const ApiContext = createContext<Client | null>(null)
const SourceClientsContext = createContext<((source: SourceRef) => Client) | null>(null)
const ResourceClientContext = createContext<((resource: string) => Client | undefined) | null>(null)

/** The API client: the app's own, or below `MetaGate` one that sends each resource's calls to the API that serves it. */
export const useClient = () => {
  const client = useContext(ApiContext)
  if (!client) throw new Error('useClient must be used inside ApiProvider')
  return client
}

/**
 * The client of the API that serves `resource`: a source's for a resource the app draws from one, the app's own
 * otherwise. A source's client calls that API's functions with `invoke`, where `useClient()` calls the app's own.
 */
export const useResourceClient = (resource: string) => {
  const own = useClient()
  return useContext(ResourceClientContext)?.(resource) ?? own
}

/** `useResourceClient` for any resource: the client of the API that serves each, for code that reaches several. */
export const useResourceClients = () => {
  const own = useClient()
  const resourceClient = useContext(ResourceClientContext)
  return useCallback((resource: string) => resourceClient?.(resource) ?? own, [own, resourceClient])
}

/** The client of a source's API, one per URL, with the signed-in user's token; for `MetaGate`. */
export const useSourceClients = () => {
  const clientOf = useContext(SourceClientsContext)
  if (!clientOf) throw new Error('useSourceClients must be used inside ApiProvider')
  return clientOf
}

/** Gives what is below it `client` from `useClient()`, and the client of a resource's API from `useResourceClient()`. */
export const ClientProvider = ({ client, resourceClient, children }: { client: Client; resourceClient: (resource: string) => Client | undefined; children: ReactNode }) => (
  <ApiContext.Provider value={client}>
    <ResourceClientContext.Provider value={resourceClient}>{children}</ResourceClientContext.Provider>
  </ApiContext.Provider>
)

export type ApiProviderProps = {
  /** Defaults to `/api/v1` on the current origin. */
  baseUrl?: string
  /** Where the client's sockets connect, when not on `baseUrl`'s origin (see `ClientOptions.socketOrigin`). */
  socketOrigin?: ClientOptions['socketOrigin']
  /** A ready-made client, for tests; skips the meta-version watcher. */
  client?: Client
  /** Ready-made clients of the sources `/meta` names, by their URL, for stories and tests. */
  sources?: Record<string, Client>
  /** The `fetch` the built client uses, for tests that keep the meta-version watcher. */
  fetch?: ClientOptions['fetch']
  queryClient?: QueryClient
  /** The bearer token source, and what to do when the session is over; see `createAuthSession`. */
  token?: ClientOptions['token']
  onUnauthenticated?: () => void
  /** Keeps the cache's queries between starts, for someone signed in as themselves; see `createQueryPersistence`. */
  persistence?: QueryPersistence
  children: ReactNode
}

/**
 * Owns the query cache and the API client; refetches `/meta` whenever `X-Meta-Version` changes. The version is
 * compared only with the last one seen: it hashes the models and roles, while the `/meta` ETag hashes the whole
 * per-caller body, so the two never match. The data on screen refetches whenever the window regains focus, unless a
 * form holds unsaved changes (`usePauseFocusRefresh`). With `persistence`, it starts from the queries cached for its
 * owner, which refetch as they are used.
 */
export const ApiProvider = ({ baseUrl, socketOrigin, client: given, sources, fetch, queryClient: givenQueryClient, token, onUnauthenticated, persistence, children }: ApiProviderProps) => {
  const [focusRefresh] = useState(createFocusRefresh)
  // The cached queries are in the client before anything below draws, so the first render shows them.
  const [{ queryClient, startedAt }] = useState(() => {
    const queryClient = givenQueryClient ?? new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: false, refetchOnWindowFocus: focusRefresh.refetchOnWindowFocus } } })
    persistence?.restore(queryClient)
    return { queryClient, startedAt: Date.now() }
  })
  useEffect(() => persistence?.subscribe(queryClient), [persistence, queryClient])
  useEffect(() => (persistence ? keepCachedOnFailure(queryClient, startedAt) : undefined), [persistence, queryClient, startedAt])
  useEffect(() => focusManager.setEventListener(listenToWindowFocus), [])
  const metaVersion = useRef<string | undefined>(undefined)
  const client = useMemo(
    () =>
      given ??
      createClient({
        baseUrl,
        ...(socketOrigin && { socketOrigin }),
        fetch,
        token,
        onUnauthenticated,
        onMetaVersion: (version) => {
          const previous = metaVersion.current
          metaVersion.current = version
          if (previous === undefined || previous === version) return
          // A page that met another Protobase version keeps its `/meta` until it reloads (see `keepOnVersionChange`).
          if (queryClient.getQueryData<MetaData>(keys.meta)?.versionChange) return
          // An in-flight `/meta` refetch is reused, so a version that keeps moving costs one request, not a loop.
          void queryClient.invalidateQueries({ queryKey: keys.meta }, { cancelRefetch: false })
        },
      }),
    [given, baseUrl, socketOrigin, fetch, queryClient, token, onUnauthenticated],
  )
  // A source's client sends the user's token, and refetches the source's `/meta` when its version moves. A 401 there
  // does not sign the user out of the app: it is that API's answer, which the source's resources show.
  const sourceClient = useMemo(() => {
    const made = new Map<string, Client>()
    return (source: SourceRef) => {
      const ready = sources?.[source.url] ?? made.get(source.url)
      if (ready) return ready
      let seen: string | undefined
      const client = createClient({
        baseUrl: source.url,
        fetch,
        token,
        onMetaVersion: (version) => {
          const previous = seen
          seen = version
          if (previous === undefined || previous === version) return
          void queryClient.invalidateQueries({ queryKey: keys.sourceMetas(source.url) }, { cancelRefetch: false })
        },
      })
      made.set(source.url, client)
      return client
    }
  }, [sources, fetch, token, queryClient])
  return (
    <QueryClientProvider client={queryClient}>
      <ApiContext.Provider value={client}>
        <SourceClientsContext.Provider value={sourceClient}>
          <FocusRefreshContext.Provider value={focusRefresh}>
            <ClientStartContext.Provider value={startedAt}>{children}</ClientStartContext.Provider>
          </FocusRefreshContext.Provider>
        </SourceClientsContext.Provider>
      </ApiContext.Provider>
    </QueryClientProvider>
  )
}
