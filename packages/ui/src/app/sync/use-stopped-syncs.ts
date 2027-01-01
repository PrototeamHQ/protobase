import { useQuery } from '@tanstack/react-query'
import type { StoppedSync } from '@protobase/client'
import { useClient } from '../../data/api-provider'
import type { MetaData } from '../../data/meta-data'
import { keys } from '../../data/query-keys'
import { sourceOfResource } from '../../data/source-routing'

/** How often an open page looks whether a sync stopped or works again. */
const every = 30_000

/** The resources of this app whose sync stopped, asked for when the reader sees any with a sync. */
export const useStoppedSyncs = (meta: MetaData): readonly StoppedSync[] => {
  const client = useClient()
  const sourceOf = sourceOfResource((meta.sources ?? []).map((status) => status.source))
  const enabled = Object.values(meta.resources).some((model) => model.sync && !sourceOf(model.name))
  return useQuery({ queryKey: keys.syncStatus(), queryFn: () => client.syncStatus(), enabled, refetchInterval: every }).data ?? []
}
