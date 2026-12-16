import { useMemo } from 'react'
import type { LayoutNode } from '@protobase/layout'
import type { ResourceModel } from '@protobase/schema'
import { InSidebarRow } from './pages/in-sidebar-row'
import { RootRecordScope } from './pages/record-scope'
import { RenderNode } from './pages/render-node'

type Props = { tree: LayoutNode; model: ResourceModel; record: Record<string, unknown>; recordKey: string }

/**
 * A sidebar group's row tree (`nav.recent.row`) drawn for one of its records, as the record page draws its block trees
 * in its own record: `@root`, which its bare names read. It reads nothing of its own: the group's list read selected
 * the fields it reads.
 */
export const NavRowContent = ({ tree, model, record, recordKey }: Props) => {
  const scope = useMemo(() => ({ model, record, key: recordKey }), [model, record, recordKey])
  return (
    <InSidebarRow value={true}>
      <RootRecordScope value={scope}>
        <RenderNode node={tree} />
      </RootRecordScope>
    </InSidebarRow>
  )
}
