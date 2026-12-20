import { useMemo } from 'react'
import { defaultListPage, type LayoutNode } from '@protobase/layout'
import { viewOfList } from '@protobase/schema/internal'
import { humanize } from '../live/naming'
import { Notice, useAdminMeta } from './meta-gate'
import { listedResource } from './current-address'
import { type ListAddress } from './use-app-address'
import { SavedList } from './saved/saved-list'
import { SavedSearches } from './searches/saved-searches'
import { SignInPrompt } from '../auth/sign-in-prompt'
import { ListPageScope } from './list-page-blocks/list-page-context'
import { useListPageState, type ListPageInput } from './list-page-blocks/use-list-page-state'
import { RenderNode } from './pages/render-node'
import { text as appText } from './messages'
import { text } from './list-messages'
import { PageStateStores } from './state/page-state'

/**
 * A resource's list: its rows, with `listOf` the records its relation points at (`SavedList`), or with `searchesOf` the
 * user's saved searches and what each finds (`SavedSearches`). A visitor who cannot see the resource is told what
 * signing in gives, when its view says (`SignInPrompt`). The state its blocks read, `@action`, `@read` and `@dialog`,
 * is held around the whole page, so its bulk actions and the dialogs they open report there too.
 */
export const ListPage = (props: { address: ListAddress }) => (
  <PageStateStores>
    <ListPageContent {...props} />
  </PageStateStores>
)

const ListPageContent = ({ address }: { address: ListAddress }) => {
  const { resources, views, signIn } = useAdminMeta()
  const model = resources[address.resource]
  const prompt = signIn?.[address.resource]
  if (!model) return prompt ? <SignInPrompt as="page" prompt={prompt.signIn} /> : <Notice title={appText('notFound')}>{appText('noResource', { name: address.resource })}</Notice>
  const view = viewOfList(views[address.resource], address.list)
  if (address.list !== undefined && !view) return <Notice title={appText('notFound')}>{text('noList', { name: address.list })}</Notice>
  if (view?.searchesOf) return <SavedSearches model={model} view={view} />
  const listed = listedResource(resources, views, address.resource, address.list)
  if (view && listed.listOf) {
    const target = listed.model!
    return (
      <SavedList model={model} view={view} target={target}>
        {(scope) => <LoadedList model={target} address={address} scope={scope} heading={{ title: view.names?.plural ?? humanize(model.name), subtitle: view.help }} />}
      </SavedList>
    )
  }
  return <LoadedList model={model} address={address} />
}

// The block types a list page's tree places, so each block leaves out what the page places on its own
const placedTypes = (tree: LayoutNode): Set<string> => {
  const types = new Set<string>()
  const walk = (node: LayoutNode) => {
    if (!node.custom) types.add(node.type)
    for (const child of node.children) if (typeof child !== 'string') walk(child)
  }
  walk(tree)
  return types
}

type LoadedListProps = Omit<ListPageInput, 'placed'>

/**
 * The list page's tree drawn around the list's state: the view's own, as /meta serves it, or the default page for a
 * resource without a view.
 */
const LoadedList = ({ model, address, scope, heading }: LoadedListProps) => {
  const meta = useAdminMeta()
  const view = viewOfList(meta.views[model.name], address.list)
  const tree = useMemo(() => (view?.listPage as LayoutNode | undefined) ?? defaultListPage(), [view?.listPage])
  const placed = useMemo(() => placedTypes(tree), [tree])
  const state = useListPageState({ model, address, ...(scope && { scope }), ...(heading && { heading }), placed })
  return (
    <ListPageScope value={state}>
      <RenderNode node={tree} />
    </ListPageScope>
  )
}
