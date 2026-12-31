import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { SyncItem } from '@protobase/client'
import type { ResourceModel } from '@protobase/schema'
import { useClient } from '../../data/api-provider'
import { keys } from '../../data/query-keys'

/** How soon a change on its way is looked at again. */
const whileWaiting = 3000

/** Whether a change waits for a person. */
export const isOpen = (item: SyncItem) => item.state === 'conflict' || item.state === 'failed'

/** The changes of a record that the system it is synced with does not have yet, by field, and choosing whose value stays of those that wait for a person. */
export const useRecordSync = (model: ResourceModel, recordKey: string, enabled: boolean) => {
  const client = useClient()
  const queryClient = useQueryClient()
  const { data } = useQuery({
    queryKey: keys.recordSync(model.name, recordKey),
    queryFn: () => client.recordSync(model.name, recordKey),
    enabled: enabled && (model.sync?.pushed.length ?? 0) > 0,
    refetchInterval: ({ state }) => (state.data?.items.some((item) => !isOpen(item)) ? whileWaiting : false),
  })
  const settle = useMutation({
    mutationFn: (choice: Parameters<typeof client.settle>[2]) => client.settle(model.name, recordKey, choice),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.record(model.name, recordKey) }),
  })
  return {
    /** The other system, as people call it. */
    source: model.sync?.label ?? '',
    /** Whether changes wait until the other system works again. */
    held: data?.held ?? false,
    /** Whether the other system has the record, and so a value to go back to. */
    inSource: data?.in_source ?? false,
    items: new Map((data?.items ?? []).map((item) => [item.field, item])),
    settle,
  }
}

export type RecordSyncState = ReturnType<typeof useRecordSync>
