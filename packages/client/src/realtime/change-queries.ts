import type { ResourceModel } from '@protobase/schema'
import { changeFilter } from './change-filter'
import type { RealtimeChangeFilter } from './realtime-types'

/** One live query a `postgres_changes` listener needs: of one live resource, with the resource's filter, if any. */
export type ChangeQuery = { listener: number; resource: ResourceModel; filter?: string }

const unavailable = ({ schema = 'public', table, filter }: RealtimeChangeFilter) =>
  `Unable to subscribe to changes with given parameters. Please check Realtime is enabled for the given connect parameters: [schema: ${schema}, table: ${table ?? '*'}, filters: ${filter ?? '[]'}]`

/**
 * The live queries of a channel's `postgres_changes` listeners, by index: one for each live resource the caller may
 * read whose table a listener names, by `schema` (`*` for any) and `table` (any when left out or `*`). An error text,
 * as realtime-js reports it, for a listener whose table is no such resource or whose filter cannot be followed.
 */
export const changeQueries = (resources: readonly ResourceModel[], listeners: readonly RealtimeChangeFilter[]): ChangeQuery[] | { error: string } => {
  const queries: ChangeQuery[] = []
  for (const [listener, wanted] of listeners.entries()) {
    const schema = wanted.schema ?? 'public'
    const matched = resources.filter((resource) => resource.live && (schema === '*' || (resource.table.schema ?? 'public') === schema) && (!wanted.table || wanted.table === '*' || resource.table.name === wanted.table))
    if (matched.length === 0) return { error: unavailable(wanted) }
    for (const resource of matched) {
      if (!wanted.filter) {
        queries.push({ listener, resource })
        continue
      }
      const filter = changeFilter(resource, wanted.filter)
      if (typeof filter !== 'string') return filter
      queries.push({ listener, resource, filter })
    }
  }
  return queries
}
