import { useCallback, useContext } from 'react'
import { livePollMs, type RelayLiveHandlers } from '@protobase/client'
import { useClient } from './api-provider'
import { MetaContext } from './meta-context'

/** Without the relay nothing tells the page of changes, so what it follows is read again every `livePollMs`. */
const pollLive = (handlers: RelayLiveHandlers) => {
  const timer = setInterval(() => handlers.onResync?.(), livePollMs)
  return () => clearInterval(timer)
}

/**
 * How the page hears of live changes: over live queries on the relay's socket in an app with the relay, else by
 * reading what it follows again on a poll, as the window's focus also does for every query.
 */
export const useFollowLive = () => {
  const client = useClient()
  const relayed = Boolean(useContext(MetaContext)?.relay)
  return useCallback((handlers: RelayLiveHandlers) => (relayed ? client.relay.live(handlers) : pollLive(handlers)), [client, relayed])
}
