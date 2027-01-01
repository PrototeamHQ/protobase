import { useQueries } from '@tanstack/react-query'
import type { ResourceModel } from '@protobase/schema'
import { useClient } from '../../data/api-provider'
import { labelsQueryOptions } from '../../live/relation-labels'
import { useAdminMeta } from '../meta-gate'
import { chosenRelations, filterChips, type ValueNames } from './saved-search'

/** A saved filter of `model`'s list as chips, with the records its relation facets choose named once they have loaded. */
export const useFilterChips = (model: ResourceModel, text: string) => {
  const client = useClient()
  const { resources, views } = useAdminMeta()
  const view = views[model.name]
  const chosen = Object.entries(chosenRelations(model, view, text)).flatMap(([field, ids]) => {
    const target = resources[model.fields[field]!.relation!.resource]
    return target ? [{ field, query: labelsQueryOptions(client, target, ids, views[target.name]) }] : []
  })
  const named = useQueries({ queries: chosen.map(({ query }) => query) })
  const names: ValueNames = Object.fromEntries(chosen.map(({ field }, index) => [field, Object.fromEntries(named[index]?.data ?? [])]))
  return filterChips(model, view, text, names)
}
