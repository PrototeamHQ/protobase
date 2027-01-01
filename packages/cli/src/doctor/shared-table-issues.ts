import type { ResourceModel } from '@protobase/schema'
import type { Issue } from './check'

const docs = 'https://docs.protobase.net/reference/ui-config/#a-subset-of-a-resource-is-a-filtered-view'

/**
 * A warning for each table more than one of the app's resources reads, as one of them is then usually a subset of the
 * other, without its filters, actions and links.
 */
export const sharedTableIssues = (models: ResourceModel[]): Issue[] => {
  const byTable = new Map<string, ResourceModel[]>()
  for (const model of models) {
    const table = `${model.table.schema ?? 'public'}.${model.table.name}`
    byTable.set(table, [...(byTable.get(table) ?? []), model])
  }
  return [...byTable].flatMap(([table, sharing]): Issue[] => {
    if (sharing.length < 2) return []
    return [
      {
        severity: 'warning',
        resource: sharing.map((model) => model.name).join(', '),
        message: `${sharing.length} resources on the table ${table}, so the filters, actions and links of one do not apply to the records of another`,
        suggestion: `keep one resource and show each subset as a filtered view of it: ${docs}`,
      },
    ]
  })
}
