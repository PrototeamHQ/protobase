import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { ResourceModel, ViewModel } from '@protobase/schema'
import { useClient } from '../data/api-provider'
import { labelsQueryOptions, type Labels } from '../live/relation-labels'

/** The names of the chosen records, fetched in one list call; the previous names stay while the next ones load. */
export const usePickedLabels = (target: ResourceModel, view: ViewModel | undefined, ids: string[]): Labels => {
  const client = useClient()
  const labels = useQuery({
    ...labelsQueryOptions(client, target, ids, view),
    enabled: ids.length > 0,
    placeholderData: keepPreviousData,
    select: (entries) => new Map(entries),
  })
  return labels.data ?? new Map()
}
