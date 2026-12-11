import { queryString } from '../query-string'
import type { Transport } from '../transport'

/**
 * The live token of a read of `resource` with the list `filter` (`Prefer: live`): one record read, and every field the
 * caller may read, so the token covers each row the filter keeps with all of them. Undefined when the read gives none,
 * such as for a filter the change stream cannot match.
 */
export const readFilteredLiveToken = async (send: Transport, resource: string, filter: string | undefined) => {
  const response = await send({ method: 'GET', path: `/${encodeURIComponent(resource)}`, query: queryString({ page_size: 1, filter }), headers: { prefer: 'live' }, cache: 'no-store' })
  return response.headers.get('protobase-live') ?? undefined
}
