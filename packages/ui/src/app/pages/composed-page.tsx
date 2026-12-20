import { appPath } from '@protobase/schema'
import { Notice, useAdminMeta } from '../meta-gate'
import { RevealWhenLoaded } from '../reveal-when-loaded'
import { PlanReadsProvider } from './plan-reads'
import { PageActionsProvider } from './page-actions'
import { RenderNode } from './render-node'
import { StartBlockQueries } from './start-block-queries'
import { PageParamsProvider, pageAddress } from './page-params'
import { PageTabsProvider } from './page-tabs'
import { text } from './messages'

/**
 * `/<page>`, and `/<page>/<tab>` for one of its tabs, with its parameters in the query: the page's tree as `/meta` gave
 * it to this user, its planned reads all started as it opens, shown once its parts have their first data. As a
 * resource's create page, `create`, it sits at `/<resource>/new`, its parameters the create address's values.
 */
export const ComposedPage = ({ name, tab, params, create }: { name: string; tab?: string; params?: Readonly<Record<string, string>>; create?: string }) => {
  const page = useAdminMeta().pages[name]
  if (!page) return <Notice title={text('notFound')}>{text.rich('noPage', { page: name })}</Notice>
  // A tab keeps the page's parameters, as its SelectInputs above the tabs hold them
  const pathOf = (shown: string | undefined) => appPath(pageAddress({ page: name, ...(shown && { tab: shown }), given: params ?? {} }))
  return (
    <PageTabsProvider route={{ ...(tab && { tab }), pathOf }}>
      <PageParamsProvider page={name} {...(tab && { tab })} {...(create && { create })} tree={page.tree} {...(params && { given: params })}>
        <PlanReadsProvider tree={page.tree} plan={page.reads}>
          <StartBlockQueries tree={page.tree} plan={page.reads} />
          <RevealWhenLoaded>
            <PageActionsProvider {...(page.actions && { actions: page.actions })}>
              <RenderNode node={page.tree} at="" />
            </PageActionsProvider>
          </RevealWhenLoaded>
        </PlanReadsProvider>
      </PageParamsProvider>
    </PageTabsProvider>
  )
}
