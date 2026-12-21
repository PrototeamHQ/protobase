import { useQueries } from '@tanstack/react-query'
import { isApiError } from '@protobase/client'
import { printFilter, createWhere, type ResourceModel } from '@protobase/schema'
import { useClient } from '../data/api-provider'
import { keys } from '../data/query-keys'
import type { IncomingRelation } from './incoming-relations'

const where = createWhere()

/** How many records point at the record, `undefined` while it loads, or `'failed'` when the count could not be read. */
export type IncomingCount = { count: number; exact: boolean } | 'failed' | undefined

// The API refused the list, as for a resource or filter the caller may not use: the relation is none of theirs. A
// failure of the server or the network, such as a database out of connections, says nothing of the relation.
const refused = (error: unknown) => isApiError(error) && error.status >= 400 && error.status < 500

/**
 * How many records point at `key` through each relation: `undefined` while loading, left out when the list is refused.
 * A count that fails otherwise is read twice more, then kept as `'failed'`, so a passing failure never hides a relation.
 */
export const useIncomingCounts = (relations: IncomingRelation[], resources: Record<string, ResourceModel>, key: string) => {
  const client = useClient()
  const counts = useQueries({
    queries: relations.map((relation) => {
      const filter = printFilter(where.eq(relation.field, key))
      return {
        queryKey: keys.list(relation.resource, filter, '', 1, 'incoming'),
        queryFn: async () => {
          const page = await client.list(relation.resource, { filter, pageSize: 1, count: 'exact', fields: resources[relation.resource]!.primaryKey })
          return { count: page.totalSize ?? page.totalSizeEstimate, exact: page.totalSize !== undefined }
        },
        retry: (failures: number, error: Error) => !refused(error) && failures < 2,
      }
    }),
  })
  return relations.flatMap((relation, index): Array<{ relation: IncomingRelation; count: IncomingCount }> => {
    const result = counts[index]!
    if (result.error) return refused(result.error) ? [] : [{ relation, count: 'failed' }]
    return [{ relation, count: result.data }]
  })
}
