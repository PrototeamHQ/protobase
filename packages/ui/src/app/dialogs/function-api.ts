import { useMemo } from 'react'
import { sourceOfResource } from '../../data/source-routing'
import { useAdminMeta } from '../meta-gate'

/**
 * The API a function read around `resource` asks, as its cache key names it: the URL of the source the app draws the
 * resource from, or `''` for the app's own, whatever its resource. So a page part reading what the top bar reads, such
 * as the workspace's billing, draws at once from the answer the page already holds.
 */
export const useFunctionApi = (resource: string) => {
  const { sources } = useAdminMeta()
  return useMemo(() => sourceOfResource((sources ?? []).map((status) => status.source))(resource)?.url ?? '', [sources, resource])
}
