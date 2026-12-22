import { useQueries } from '@tanstack/react-query'
import { filterText, maxPerPage, planReadId, readsOf, sortText, type LayoutNode, type LayoutValue } from '@protobase/layout'
import type { ResourceModel, ViewModel } from '@protobase/schema'
import { useClient } from '../../data/api-provider'
import { listEveryPage } from '../../data/list-every-page'
import { keys } from '../../data/query-keys'
import type { RouteTarget } from '../../primitives/route-link'
import { useAdminMeta } from '../meta-gate'
import { usePlannedReads } from './plan-reads'

// An element that declares its reads, a built-in block of several such as a `Graph`, or a frame element, draws them
// from the page's plan, which started them as the page opened: the element only draws. Outside a page's plan, such as in
// a record view, each read is made here instead.

/** One read an element declares: the records of `model` it holds, while they load or once they failed. */
export type ComponentRead = { model: ResourceModel; view: ViewModel | undefined; rows: Record<string, unknown>[]; isPending: boolean; error: Error | null }

/** The record a component's `select` chose, by its key as the address holds it, and the page with another chosen. */
export type ComponentSelect = { chosen: string | undefined; linkTo: (key: string | undefined) => RouteTarget }

/** Each read an element declares, by the prop that names its resource, such as `nodes`; one naming no resource is left out. */
export type ComponentReads = Record<string, ComponentRead>

const prop = (node: LayoutNode, name: string | undefined) => (name === undefined ? undefined : (node.props[name] as LayoutValue | undefined))

/**
 * The records each read an element declares holds, by the prop that names its resource: a custom component's, or a
 * built-in block's of several, such as a `Graph`'s `nodes` and `edges`, or a frame element's. `node` has its filters filled.
 */
export const useElementReads = (node: LayoutNode, at: string | undefined): ComponentReads => {
  const { resources, views } = useAdminMeta()
  const client = useClient()
  const declared = readsOf(node).flatMap(({ reads, part }) => {
    const model = resources[String(prop(node, reads.resource))]
    return model ? [{ reads, part, model }] : []
  })
  const planned = usePlannedReads(at === undefined ? [] : declared.map(({ part }) => planReadId({ block: at, part })))
  const own = useQueries({
    queries: declared.map(({ reads, model }, index) => {
      const filter = filterText(prop(node, reads.filter)) ?? ''
      const sort = sortText(prop(node, reads.sort)) ?? ''
      const limit = prop(node, reads.limit)
      const pageSize = typeof limit === 'number' ? limit : maxPerPage
      const all = prop(node, reads.all) === true
      const params = { filter: filter || undefined, orderBy: sort || undefined, pageSize }
      return {
        enabled: planned[index] === undefined,
        queryKey: [...keys.list(model.name, filter, sort, pageSize, ''), ...(all ? ['all'] : [])],
        queryFn: () => (all ? listEveryPage(client, model.name, params) : client.list(model.name, params)),
      }
    }),
  })
  const reads = Object.fromEntries(
    declared.map(({ reads: names, model }, index) => {
      const fromPlan = planned[index]
      const read = own[index]!
      const loaded = fromPlan ?? { isPending: read.isPending, error: read.error, rows: read.data?.items ?? [] }
      return [names.resource, { model, view: views[model.name], rows: loaded.rows, isPending: loaded.isPending, error: loaded.error }]
    }),
  )
  return reads
}
