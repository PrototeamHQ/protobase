import { useEffect, useMemo } from 'react'
import { useQueryClient, type InfiniteData, type QueryClient } from '@tanstack/react-query'
import type { ListPage, QueryRowChange } from '@protobase/client'
import { useAdminMeta } from '../app/meta-gate'
import { useRelay } from '../relay/relay-context'
import { useClient } from './api-provider'
import { applyRows } from './live-rows'
import { listPagesQuery, useList, type UseListParams } from './use-list'

type Row = Record<string, unknown>

// The topics joined, per query cache, by name: how many lists follow each, and how to leave it with the last of them.
const joined = new WeakMap<QueryClient, Map<string, { lists: number; leave: () => void }>>()

// The topics whose query the relay refused, per query cache, which their lists read again on a poll instead.
const refused = new WeakMap<QueryClient, Set<string>>()

/** How often a list whose query the relay refused is read again, as a resource the relay cannot keep live is. */
export const refusedPollMs = 30_000

// A topic's name of its own for one query: its key as text, which several lists of the same query share.
const topicOf = (queryKey: readonly unknown[]) => {
  let hash = 0
  for (const char of JSON.stringify(queryKey)) hash = (Math.imul(31, hash) + char.charCodeAt(0)) | 0
  return `list-${(hash >>> 0).toString(36)}`
}

/**
 * `useList` of a live resource that follows its own query on the app's realtime relay: it reads with a live token, of
 * the fields it declares that the reader may read, and joins the read's own live topic with it, which carries the rows
 * that enter, change or leave the query from that read on. They change the pages held at once, with no read: a new
 * row goes on top of a list newest first, a changed one takes its values, one that left goes. What they cannot
 * change, such as a row with a field the stream cannot give, the topic ending or the socket coming back, reads the
 * list again, with a new token. A query the relay's changes service refuses, as it will each time, is read again
 * every `refusedPollMs` instead. Without the relay, or for a resource that is not live, it is `useList`.
 */
export const useLiveList = (resource: string, { fields, ...params }: UseListParams & { fields: string[] }) => {
  const client = useClient()
  const relay = useRelay()
  const queryClient = useQueryClient()
  const model = useAdminMeta().resources[resource]
  const live = Boolean(relay && model?.live)
  // Only the fields the reader may read, which the read would refuse otherwise.
  const readable = useMemo(() => fields.filter((name) => model?.fields[name]), [fields, model])
  const request = { ...params, fields: readable, ...(live && { live: true as const }) }
  const { queryKey } = listPagesQuery(client, resource, request)
  const topic = topicOf(queryKey)
  const polled = refused.get(queryClient)?.has(topic) ?? false
  const list = useList(resource, { ...request, ...(polled && { refetchInterval: refusedPollMs }) })
  const token = list.data?.pages[0]?.liveToken
  const newestFirst = /^\s*\S+\s+desc\s*$/i.test(params.orderBy ?? '')

  useEffect(() => {
    if (!live || !token || !model || polled) return
    const topics = joined.get(queryClient) ?? new Map<string, { lists: number; leave: () => void }>()
    joined.set(queryClient, topics)
    const known = topics.get(topic)
    if (known) {
      known.lists++
    } else {
      const reread = () => void queryClient.invalidateQueries({ queryKey, exact: true })
      const onRows = (rows: QueryRowChange[]) => {
        const data = queryClient.getQueryData<InfiniteData<ListPage<Row>>>(queryKey)
        const applied = data && applyRows(data, model, readable, newestFirst, rows)
        if (applied) queryClient.setQueryData(queryKey, applied)
        else reread()
      }
      const onRefused = () => {
        refused.set(queryClient, (refused.get(queryClient) ?? new Set()).add(topic))
        reread()
      }
      topics.set(topic, { lists: 1, leave: client.relay.query({ topic, token, onRows, onStale: reread, onRefused }) })
    }
    return () => {
      const entry = topics.get(topic)
      if (!entry || --entry.lists > 0) return
      topics.delete(topic)
      entry.leave()
    }
    // The query key is the topic's, so the topic and the token say when to join again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, token, topic, client, queryClient, model, polled])

  return list
}
