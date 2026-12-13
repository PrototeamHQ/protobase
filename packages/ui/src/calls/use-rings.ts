import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useState } from 'react'
import { ringNotice } from '@protobase/schema/internal'
import { useClient } from '../data/api-provider'
import { useFollowLive } from '../data/use-follow-live'
import { keys } from '../data/query-keys'
import { ringingAt, ringsUntil, stillHidden, unhidden } from './ringing'

// Without the relay, how often the rings are read again: well within the 30 seconds a call rings, so each shows.
const ringPollMs = 5_000

/**
 * The calls ringing the signed-in user now, while `enabled`: read on load, and again whenever the relay the page
 * already holds says they changed, as when the user answers on another device, declines or the call ends, or every
 * `ringPollMs` without the relay; each stops by itself once its time is up. `decline` stops one on every page of
 * theirs, `hide` only on this one.
 */
export const useRings = (enabled: boolean) => {
  const client = useClient()
  const queryClient = useQueryClient()
  const followLive = useFollowLive(ringPollMs)
  const query = useQuery({ queryKey: keys.rings, queryFn: async () => ringsUntil(await client.rings.list(), Date.now()), enabled })

  useEffect(() => {
    if (!enabled) return
    const again = () => void queryClient.invalidateQueries({ queryKey: keys.rings })
    return followLive({ resources: [], onChanges: (changes) => changes.some((change) => change.resource === ringNotice) && again(), onResync: again })
  }, [followLive, queryClient, enabled])

  // The calls hidden here, kept apart from the rings read, so a read before the server stops one does not show it again.
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set())
  useEffect(() => {
    if (query.data) setHidden((calls) => stillHidden(calls, query.data))
  }, [query.data])

  const [now, setNow] = useState(() => Date.now())
  const { ringing, next } = ringingAt(unhidden(query.data ?? [], hidden), Math.max(now, query.dataUpdatedAt))
  useEffect(() => {
    if (next === undefined) return
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, next - Date.now()))
    return () => clearTimeout(timer)
  }, [next])

  // A ring answered here shows no more at once, before the server has the join that stops it.
  const hide = useCallback((call: string) => setHidden((calls) => new Set(calls).add(call)), [])
  const decline = useMutation({
    mutationFn: (call: string) => client.rings.decline(call),
    onMutate: hide,
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.rings }),
  })
  return { ringing, decline: decline.mutate, hide }
}
