import type { LayoutItemModel, ResourceModel } from '@protobase/schema'
import { formatInt } from '../format/number'
import { Skeleton } from '../primitives/skeleton'
import { SidebarCard } from '../record-view'
import { incomingAddress, incomingRelations } from './incoming-relations'
import { useAdminMeta } from './meta-gate'
import { useProjectUi } from './pages/project-ui'
import { LinkRow } from './link-row'
import { useIncomingCounts } from './use-incoming-counts'
import { text } from './record-messages'

type IncomingCardProps = { model: ResourceModel; recordKey: string; layout: LayoutItemModel[] }

/** The rail's card of the records pointing at this one: per resource and field, how many, linking to them in their list. */
export const IncomingCard = ({ model, recordKey, layout }: IncomingCardProps) => {
  const { resources, views } = useAdminMeta()
  const { components } = useProjectUi()
  const relations = incomingRelations(model, resources, views, layout, (component) => Boolean(components?.[component]))
  const counts = useIncomingCounts(relations, resources, recordKey)
  if (counts.length === 0) return null
  return (
    <SidebarCard title={text('relatedRecords')}>
      <ul className="-mx-2">
        {counts.map(({ relation, count }) => (
          <li key={`${relation.resource}.${relation.field}`}>
            <LinkRow
              to={incomingAddress(relation, recordKey)}
              label={relation.label}
              // A count that could not be read shows none; the link still leads to the records
              {...(count !== 'failed' && { trailing: count === undefined ? <Skeleton className="h-4 w-6" /> : `${formatInt(count.count)}${count.exact ? '' : '+'}` })}
            />
          </li>
        ))}
      </ul>
    </SidebarCard>
  )
}
