import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import type { RecordCall } from '@protobase/client'
import { useAdminMeta } from '../app/meta-gate'
import { useClient } from '../data/api-provider'
import { keys } from '../data/query-keys'
import { useRelay } from '../relay/relay-context'
import { followRecordCalls } from './follow-record-calls'

/**
 * A record's latest calls, the one going on first, kept current as the server sends them whenever they change: over the
 * record's channel of the app's realtime relay when it has one, else over the record's own channel, on the one socket
 * the page shares for every channel it holds. Either way, following a record's calls opens no connection of its own
 * on a page that holds a channel already.
 */
export const useRecordCalls = (resource: string, recordKey: string) => {
  const client = useClient()
  const queryClient = useQueryClient()
  const app = Boolean(useAdminMeta().relay)
  const context = useRelay()
  const key = keys.recordCalls(resource, recordKey)
  const query = useQuery({ queryKey: key, queryFn: () => client.calls(resource, recordKey) })

  useEffect(() => {
    const queryKey = keys.recordCalls(resource, recordKey)
    return followRecordCalls(client, { app, context }, resource, recordKey, {
      set: (items) => queryClient.setQueryData<RecordCall[]>(queryKey, items),
      reread: () => void queryClient.invalidateQueries({ queryKey }),
    })
  }, [client, queryClient, app, context, resource, recordKey])

  return { ...query, ongoing: query.data?.find((call) => call.ended_at === null) }
}
