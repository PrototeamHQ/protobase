import { useMemo } from 'react'
import type { LayoutNode, ReadPlan } from '@protobase/layout'
import { PlanReadsProvider } from '../pages/plan-reads'
import { RootRecordScope, type LayoutRecord } from '../pages/record-scope'
import { RenderNode } from '../pages/render-node'
import { StartBlockQueries } from '../pages/start-block-queries'

/**
 * A focus page's surface drawn from its tree (`.record({ focus: true, tree })`), as a record page's blocks are drawn:
 * inside the page's own record, with the tree's planned reads started as it draws. Its parts fill the page around it.
 */
export const FocusTreeSurface = ({ tree, plan, scope }: { tree: LayoutNode; plan: ReadPlan | undefined; scope: LayoutRecord }) => {
  const { model, record, key, etag, permissions } = scope
  // The same scope while the record is, so the tree's reads start once
  const value = useMemo(() => ({ model, record, key, ...(etag !== undefined && { etag }), ...(permissions && { permissions }) }), [model, record, key, etag, permissions])
  return (
    <div className="absolute inset-0 flex flex-col">
      <RootRecordScope value={value}>
        <PlanReadsProvider tree={tree} plan={plan}>
          <StartBlockQueries tree={tree} plan={plan} />
          <RenderNode node={tree} at="" />
        </PlanReadsProvider>
      </RootRecordScope>
    </div>
  )
}
