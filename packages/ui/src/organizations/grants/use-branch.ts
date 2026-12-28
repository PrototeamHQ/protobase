import { useInfiniteQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { ApiError, type GrantKey } from '@protobase/client'
import { relationOptionsQuery, titleMatches } from '../../app/relation-options'
import { useClient } from '../../data/api-provider'
import { useDebounced } from '../../lib/use-debounced'
import { recordTitleField } from '../../live/model-helpers'
import { titleOf, type Branch } from './tree'

export type Editor = { organization: string; memberId: string; name: string }
export type Level = { editor: Editor; parent: GrantKey[]; branch: Branch }

export const grantsKey = (organization: string) => ['record-grants', organization] as const

/** Stored selectors, or the readable records to choose from, one page of this branch at a time. */
export const useBranch = ({ editor, parent, branch }: Level, search?: string) => {
  const { model, view, fields } = branch
  const client = useClient()
  const term = useDebounced(search, 150)
  const [unindexed, setUnindexed] = useState(false)
  const { filter, local } = model ? relationOptionsQuery(model, recordTitleField(model, view), term ?? '', unindexed || Boolean(view?.titleFrom && !model.search?.length)) : { filter: undefined, local: false }
  const input = { memberId: editor.memberId, branch: [...parent, branch.name], fields }
  const pick = search !== undefined
  const query = useInfiniteQuery({
    queryKey: [...grantsKey(editor.organization), input, pick, filter],
    meta: { startCache: false },
    gcTime: 0,
    initialPageParam: {} as { afterKey?: GrantKey; pageToken?: string },
    queryFn: ({ pageParam }) => client.recordGrants.branch({
      ...input, ...(pick ? { pick: { filter, pageToken: pageParam.pageToken } } : { afterKey: pageParam.afterKey }),
    }),
    getNextPageParam: ({ nextKey, nextPageToken }) => {
      if (nextKey !== undefined) return { afterKey: nextKey }
      if (nextPageToken) return { pageToken: nextPageToken }
      return
    },
    retry: false,
  })
  const refused = filter && query.error instanceof ApiError && query.error.slug === 'expensive-query'
  useEffect(() => {
    if (refused) setUnindexed(true)
  }, [refused])
  const nodes = query.isError ? [] : query.data?.pages.flatMap((page) => page.nodes) ?? []
  return {
    ...query,
    nodes: local ? nodes.filter((node) => node.key === '*' || titleMatches(titleOf(branch, node), term ?? '')) : nodes,
  }
}
