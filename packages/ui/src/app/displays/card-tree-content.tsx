import { useMemo } from 'react'
import type { LayoutNode } from '@protobase/layout'
import type { ResourceModel } from '@protobase/schema'
import { cn } from '../../lib/cn'
import { RootRecordScope } from '../pages/record-scope'
import { RenderNode } from '../pages/render-node'
import type { ListDisplayRow } from './list-displays'

type Props = { tree: LayoutNode; model: ResourceModel; row: ListDisplayRow; className?: string | undefined }

/**
 * A card's tree (`cardTree`) drawn for one record of the list, in that record: `@root`, which its bare names read, its
 * relations named as the list's read named them. It reads nothing of its own: the list's read selected the fields it
 * reads. It sits over the card's link, which a press anywhere else on the card still follows; only its own links and
 * buttons take a press.
 */
export const CardTreeContent = ({ tree, model, row, className }: Props) => {
  const scope = useMemo(() => ({ model, record: row.record, key: row.key, labels: row.labels }), [model, row.record, row.key, row.labels])
  return (
    <div className={cn('pointer-events-none relative z-[1] min-w-0 [&_a]:pointer-events-auto [&_button]:pointer-events-auto', className)}>
      <RootRecordScope value={scope}>
        <RenderNode node={tree} />
      </RootRecordScope>
    </div>
  )
}
