import { useQueries, useQueryClient } from '@tanstack/react-query'
import { createElement, useEffect, useMemo } from 'react'
import type { LayoutNode } from '@protobase/layout'
import type { ListPage } from '@protobase/client'
import type { ResourceModel } from '@protobase/schema'
import { navEntries } from '@protobase/schema/internal'
import type { NavRecent, NavRecord, RecordMark } from '../app-shell'
import { mergeMarks, relayMarks } from '../relay/use-relay-marks'
import { useClient } from '../data/api-provider'
import type { MetaData } from '../data/meta-data'
import { keys } from '../data/query-keys'
import { usePresence, useShownPeople } from '../presence/presence'
import { useStatuses } from '../status/use-statuses'
import { markPeople } from './marks/mark-people'
import { navItemId } from './nav-from-meta'
import { recentMarks, recentRecords, recentRequest, recentRowDiffers } from './nav-recent'
import { NavRowContent } from './nav-row-content'
import { useRecordTitle } from './titles/record-titles'
import { userMenuResources } from './user-menu-from-meta'

type Group = { model: ResourceModel; request: ReturnType<typeof recentRequest> }

type MarksOf = (records: readonly NavRecord[]) => Record<string, RecordMark> | undefined

// The group's marks hook, with each person a mark names given their presence and status.
const withPeople = (useMarks: MarksOf | undefined) =>
  useMarks &&
  ((records: readonly NavRecord[]) => {
    const marks = useMarks(records)
    const ids = Object.values(marks ?? {}).flatMap((mark) => mark.person ?? [])
    useShownPeople(ids)
    return markPeople(marks, usePresence(), useStatuses(ids).data)
  })

// The fields are in the key, so a changed row tree reads its new fields at once
const groupKey = ({ model, request }: Group) => keys.navRecent(model.name, request.filter, request.orderBy, request.pageSize, request.fields)

/**
 * Refetches a group when a record of its resource is read anew (a record page, or an app following one) and shows
 * something else than the group's row of it, so the sidebar follows the record without waiting for a write or focus.
 */
const useFollowRecords = (groups: Group[]) => {
  const queryClient = useQueryClient()
  useEffect(
    () =>
      queryClient.getQueryCache().subscribe((event) => {
        if (event.type !== 'updated' || event.action.type !== 'success') return
        const [scope, resource, key] = event.query.queryKey
        const record = (event.action.data as { record?: Record<string, unknown> } | undefined)?.record
        if (scope !== 'record' || typeof key !== 'string' || !record) return
        for (const group of groups) {
          if (group.model.name !== resource) continue
          const page = queryClient.getQueryData<ListPage<Record<string, unknown>>>(groupKey(group))
          if (page && recentRowDiffers(group.model, group.request.fields, page.items, key, record)) void queryClient.invalidateQueries({ queryKey: groupKey(group), exact: true })
        }
      }),
    [queryClient, groups],
  )
}

/**
 * The records of every sidebar group (`nav.recent`), a view's own and its named lists', by `navItemId`, one list request each, under the `list` query key so that any
 * write to the resource refreshes them, as does reading one of their records anew. The server applies the caller's
 * access, as on the list page. A group that names `marks` gets the fields they name, and one with `typing` or `unread` the relay's marks over it, its marks' people given their presence and status, and one
 * with a `row` tree that tree drawn in each record's row, from the same list read. With `enabled` false, such as outside any organization, there are none.
 */
export const useNavRecent = (meta: MetaData, basePath: string, active: { resource?: string; key?: string }, enabled = true): Record<string, NavRecent> => {
  const client = useClient()
  const titleOf = useRecordTitle()
  const groups = useMemo(() => {
    if (!enabled) return []
    const inMenu = userMenuResources(meta)
    return Object.values(meta.views).flatMap(navEntries).flatMap(({ list, entry: view }) => {
      const model = meta.resources[view.resource]
      const recent = view.nav?.recent
      return model && recent && !view.nav?.hidden && !inMenu.has(model.name) ? [{ id: navItemId(model.name, list), model, view, recent, request: recentRequest(model, view, recent), useMarks: withPeople(mergeMarks(recentMarks(recent), relayMarks(view, recent))) }] : []
    })
  }, [meta, enabled])
  useFollowRecords(groups)
  const results = useQueries({
    queries: groups.map((group) => ({
      queryKey: groupKey(group),
      queryFn: () => client.list(group.model.name, group.request),
    })),
  })
  return Object.fromEntries(
    groups.map(({ id, model, view, recent, useMarks }, index) => {
      const result = results[index]!
      if (result.isPending) return [id, { state: 'loading' }]
      if (result.isError) return [id, { state: 'error' }]
      const activeKey = active.resource === model.name ? active.key : undefined
      const tree = recent.row as LayoutNode | undefined
      const contentOf = tree && ((row: Record<string, unknown>, key: string) => createElement(NavRowContent, { tree, model, record: row, recordKey: key }))
      return [id, { state: 'ready', records: recentRecords(model, view, recent, result.data.items, basePath, activeKey, titleOf, contentOf), ...(useMarks && { useMarks }) }]
    }),
  )
}
