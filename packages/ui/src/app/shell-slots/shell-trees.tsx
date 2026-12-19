import type { MetaShell } from '@protobase/client'
import { PlanReadsProvider } from '../pages/plan-reads'
import { RenderNode } from '../pages/render-node'
import { StartBlockQueries } from '../pages/start-block-queries'

/** A tree of the shell with the reads that draw it, as `/meta` gives it. */
export type ShellTree = NonNullable<MetaShell['topBar']>[number]

/** One tree of the shell, drawn as a composed page's tree outside a record: its planned reads start as it draws. */
const ShellTreeNode = ({ tree, reads }: ShellTree) => (
  <PlanReadsProvider tree={tree} plan={reads}>
    <StartBlockQueries tree={tree} plan={reads} />
    <RenderNode node={tree} at="" />
  </PlanReadsProvider>
)

/** The shell's trees of one region, in order: the app's, then each plugin's. */
export const ShellTrees = ({ trees }: { trees: readonly ShellTree[] }) => trees.map((entry, index) => <ShellTreeNode key={index} {...entry} />)

/** The banner's trees across the page below the top bar, on the page's own background, as a strip of their own. */
export const ShellTreesBanner = ({ trees, label }: { trees: readonly ShellTree[]; label: string }) => (
  <div role="region" aria-label={label} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-2 text-sm">
    <ShellTrees trees={trees} />
  </div>
)
