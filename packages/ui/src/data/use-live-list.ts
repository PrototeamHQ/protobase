import { useEffect, useMemo, useState } from 'react'
import { useQueryClient, type InfiniteData, type QueryClient } from '@tanstack/react-query'
import type { ListPage, QueryRowChange } from '@protobase/client'
import { useAdminMeta } from '../app/meta-gate'
import { useRelay } from '../relay/relay-context'
import { useClient } from './api-provider'
import { afterReads } from './after-reads'
import { applyRows, type LiveRowsList } from './live-rows'
import { useHiddenFor } from './use-hidden-for'
import { listPagesQuery, useList, type UseListParams } from './use-list'

type Row = Record<string, unknown>

// The topics joined, per query cache, by name: how many lists follow each, and how to leave it with the last of them.
const joined = new WeakMap<QueryClient, Map<string, { lists: number; leave: () => void }>>()

// The topics whose query the relay refused, per query cache, which their lists read again on a poll instead.
const refused = new WeakMap<QueryClient, Set<string>>()

/**
 * How often a list whose query the relay refused, or whose read gave no token, such as of a filter the change stream
 * cannot test, is read again, as a resource the relay cannot keep live is.
 */
export const refusedPollMs = 30_000

// A topic's name of its own for one query: its key as text, which several lists of the same query share.
const topicOf = (queryKey: readonly unknown[]) => {
  let hash = 0
  for (const char of JSON.stringify(queryKey)) hash = (Math.imul(31, hash) + char.charCodeAt(0)) | 0
  return `list-${(hash >>> 0).toString(36)}`
}

/** `useLiveList`'s parameters: `useList`'s, the fields it reads, how often it hears (`every`) and when it stops while the tab is hidden (`hiddenFor`). */
export type LiveListParams = UseListParams & { fields: string[]; every?: number; hiddenFor?: number }

/**
 * `useList` of a live resource that follows its own query on the app's realtime relay: it reads with a live token, of
 * the fields it declares that the reader may read, and joins the read's own live topic with it, which carries the rows
 * that enter, change or leave the query from that read on. They change the pages held at once, with no read: a new
 * row goes on top of a list newest first, a changed one takes its values, one that left goes. What they cannot
 * change, such as a row with a field the stream cannot give, the topic ending or the socket coming back, reads the
 * list again, with a new token, and rows that come while a read of the list runs wait for it. A query the relay's
 * changes service refuses, as it will each time, or whose read gave no token, is read again every `refusedPollMs`
 * instead. Without the relay, or for a resource that is not live, it is `useList`.
 *
 * `every` asks to hear at most once per that many milliseconds, the latest change of each row, as a list that only
 * shows what changed needs. `hiddenFor` stops following the query once the tab has been hidden that many milliseconds,
 * and reads it again, with a new token, when the tab shows again.
 */
export const useLiveList = (resource: string, { fields, every, hiddenFor, ...params }: LiveListParams) => {
  const client = useClient()
  const relay = useRelay()
  const queryClient = useQueryClient()
  const models = useAdminMeta().resources
  const model = models[resource]
  const live = Boolean(relay && model?.live)
  // The key, which each row is known by, and the fields the reader may read, which the read would refuse otherwise.
  const readable = useMemo(() => [...new Set([...(model?.primaryKey ?? []), ...fields])].filter((name) => model?.fields[name]), [fields, model])
  const request = { ...params, fields: readable, ...(live && { live: every ? { every } : (true as const) }) }
  const { queryKey } = listPagesQuery(client, resource, request)
  const topic = topicOf(queryKey)
  const tokenless = live && queryClient.getQueryData<InfiniteData<ListPage<Row>>>(queryKey)?.pages[0]?.liveToken === undefined && queryClient.getQueryState(queryKey)?.status === 'success'
  const polled = (refused.get(queryClient)?.has(topic) ?? false) || tokenless
  const list = useList(resource, { ...request, ...(polled && { refetchInterval: refusedPollMs }) })
  const token = list.data?.pages[0]?.liveToken
  const newestBy = /^\s*(\S+)\s+desc\s*$/i.exec(params.orderBy ?? '')?.[1]
  // Away: the token the query was left with, which it does not follow again; back, a new read gives the next one.
  const away = useHiddenFor(hiddenFor)
  const [leftWith, setLeftWith] = useState<string>()
  useEffect(() => {
    if (away) setLeftWith(token)
    else if (leftWith) void queryClient.invalidateQueries({ queryKey, exact: true })
    // Only a change of `away` leaves or comes back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [away])

  useEffect(() => {
    if (!live || !token || !model || polled || away || token === leftWith) return
    const topics = joined.get(queryClient) ?? new Map<string, { lists: number; leave: () => void }>()
    joined.set(queryClient, topics)
    const known = topics.get(topic)
    if (known) {
      known.lists++
    } else {
      const reread = () => void queryClient.invalidateQueries({ queryKey, exact: true })
      const shape: LiveRowsList = { models, model, fields: readable, newestBy, labelled: Object.keys(params.labels ?? {}) }
      const rows = afterReads(queryClient, queryKey, (changes) => {
        const data = queryClient.getQueryData<InfiniteData<ListPage<Row>>>(queryKey)
        const applied = data && applyRows(data, shape, changes)
        if (applied) queryClient.setQueryData(queryKey, applied)
        else reread()
      })
      const onRefused = () => {
        refused.set(queryClient, (refused.get(queryClient) ?? new Set()).add(topic))
        reread()
      }
      const leave = client.relay.query({ topic, token, onRows: rows.onRows, onStale: reread, onRefused })
      topics.set(topic, {
        lists: 1,
        leave: () => {
          rows.stop()
          leave()
        },
      })
    }
    return () => {
      const entry = topics.get(topic)
      if (!entry || --entry.lists > 0) return
      topics.delete(topic)
      entry.leave()
    }
    // The query key is the topic's, so the topic and the token say when to join again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, token, topic, client, queryClient, model, polled, away, leftWith])

  return list
}
