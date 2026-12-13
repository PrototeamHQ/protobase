import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useContext, useEffect } from 'react'
import type { RecordCall } from '@protobase/client'
import { useClient } from '../data/api-provider'
import { MetaContext } from '../data/meta-context'
import { keys } from '../data/query-keys'
import { useRelay } from '../relay/relay-context'
import { followRecordCalls } from './follow-record-calls'

/**
 * A record's latest calls, the one going on first, kept current whenever they change: read again as the record's channel
 * of the app's realtime relay says they changed when the relay carries its resource's calls, else as the server sends them on the record's
 * own channel, on the one socket the page shares for every channel it holds. Either way, following a record's calls
 * opens no connection of its own on a page that holds a channel already.
 */
export const useRecordCalls = (resource: string, recordKey: string) => {
  const client = useClient()
  const queryClient = useQueryClient()
  // Outside the admin app, as under an `ApiProvider` of its own, there is no `/meta`, so no relay.
  const relay = Boolean(useContext(MetaContext)?.relay?.calls?.includes(resource))
  const context = useRelay()
  const key = keys.recordCalls(resource, recordKey)
  const query = useQuery({ queryKey: key, queryFn: () => client.calls(resource, recordKey) })

  useEffect(() => {
    const queryKey = keys.recordCalls(resource, recordKey)
    return followRecordCalls(client, { relay, context }, resource, recordKey, {
      set: (items) => queryClient.setQueryData<RecordCall[]>(queryKey, items),
      reread: () => void queryClient.invalidateQueries({ queryKey }),
    })
  }, [client, queryClient, relay, context, resource, recordKey])

  return { ...query, ongoing: query.data?.find((call) => call.ended_at === null) }
}
