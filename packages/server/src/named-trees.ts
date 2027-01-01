import { dialogProblems, expandTrees, structureProblems, treeRegistry, type DialogModel, type DocumentModel, type LayoutNode, type PageModel, type ShellModel, type TreeRegistry } from '@protobase/layout'
import type { BlockElementModel, FormTemplateModel, LayoutItemModel, ListModel, ResourceModel, ViewModel } from '@protobase/schema'
import { navEntries, withNavs } from '@protobase/schema/internal'
import { frameSlots, mapFrameSlots } from './view-frame-slots'

// The app's named trees (`tree()`) are gathered from every tree of the config as the server starts and expanded in
// place, before any check, read plan or pruning sees the config, so /meta serves built-in blocks only. A use is checked
// where it sits: a dialog in the record of each resource that opens it, a record page's blocks and a sidebar row in
// their view's record, as does its focus tree, a list page in the page, a record page and a card in its record, a
// create page in its form, a document in its resource's.

export type ConfigTrees = {
  pages: PageModel[]
  account: PageModel
  dialogs: DialogModel[]
  views: ViewModel[]
  documents: DocumentModel[]
  /** The form templates, each layout already the tree of its page. */
  forms?: FormTemplateModel[]
  shell: ShellModel
}

// Each block tree of a view's record page, tabs, groups and a custom item's fallback included
const viewTrees = (layout: readonly LayoutItemModel[]): BlockElementModel[] =>
  layout.flatMap((item) => {
    if (item.kind === 'blocks') return [item.tree]
    if (item.kind === 'group' || item.kind === 'tab') return viewTrees(item.items)
    return []
  })

const withTrees = <T extends LayoutItemModel>(layout: readonly T[], expand: (tree: BlockElementModel) => BlockElementModel): T[] =>
  layout.map((item): T => {
    if (item.kind === 'blocks') return { ...item, tree: expand(item.tree) }
    if (item.kind === 'group' || item.kind === 'tab') return { ...item, items: withTrees(item.items, expand) }
    return item
  })

// The lists of a view, its own and its named ones
const listsOf = (view: ViewModel): ListModel[] => [...(view.list ? [view.list] : []), ...(view.lists ?? []).flatMap((named) => (named.list ? [named.list] : []))]

// The card trees of a view's cards and board displays
const cardTrees = (view: ViewModel): BlockElementModel[] => listsOf(view).flatMap((list) => (list.displays ?? []).flatMap((display) => ((display.kind === 'cards' || display.kind === 'board') && display.cardTree ? [display.cardTree] : [])))

// A list with each of its displays' card trees expanded
const withCardTrees = (list: ListModel, expand: (tree: BlockElementModel) => BlockElementModel): ListModel =>
  list.displays ? { ...list, displays: list.displays.map((display) => ((display.kind === 'cards' || display.kind === 'board') && display.cardTree ? { ...display, cardTree: expand(display.cardTree) } : display)) } : list

const allTrees = (config: ConfigTrees): LayoutNode[] => [
  ...[...config.pages, config.account].map((page) => page.tree),
  ...config.dialogs.map((dialog) => dialog.tree),
  ...config.views.flatMap((view) => [...viewTrees(view.layout), ...navEntries(view).flatMap(({ entry }) => entry.nav?.recent?.row ?? []), ...(view.listPage ? [view.listPage] : []), ...(view.recordPage ? [view.recordPage] : []), ...(view.createPage ? [view.createPage] : []), ...(view.record && 'tree' in view.record ? [view.record.tree] : []), ...cardTrees(view), ...frameSlots(view).map((slot) => slot.element)] as LayoutNode[]),
  ...config.documents.map((document) => document.tree),
  ...(config.forms ?? []).flatMap((form) => (form.layout ? [form.layout as LayoutNode] : [])),
  ...config.shell.topBar,
  ...(config.shell.topBarEnd ?? []),
  ...config.shell.banner,
]

/**
 * The config with every use of a named tree replaced by the tree's body. `openers` are the resources whose flows open
 * each dialog. Throws when two named trees share a name, or listing every use that does not fit where it sits.
 */
export const expandConfigTrees = (config: ConfigTrees, models: Record<string, ResourceModel>, openers: ReadonlyMap<string, readonly string[]>): ConfigTrees => {
  const trees: TreeRegistry = treeRegistry(allTrees(config))
  if (trees.size === 0) return config
  const problems: string[] = []
  const expand = <T extends LayoutNode | BlockElementModel>(at: string, tree: T, root?: string): T => {
    const expanded = expandTrees(tree as LayoutNode, { models, trees, ...(root !== undefined && { root }) })
    problems.push(...expanded.problems.map((problem) => `${at}: ${problem}`))
    return expanded.tree as T
  }
  // A page's and a dialog's structure is checked as they are declared, with each use unchecked, so their bodies are checked here
  const structure = (at: string, tree: LayoutNode, expanded: LayoutNode, problemsOf: (tree: LayoutNode) => string[]) => {
    if (expanded !== tree) problems.push(...problemsOf(expanded).map((problem) => `${at}: ${problem}`))
    return expanded
  }
  const page = (entry: PageModel) => {
    const at = `Page "${entry.name}"`
    const pageActions = new Set((entry.actions ?? []).map((action) => action.name))
    return { ...entry, tree: structure(at, entry.tree, expand(at, entry.tree), (tree) => structureProblems(tree, undefined, { pageActions })) }
  }
  // A dialog is one tree, checked in each record that opens it
  const dialog = (entry: DialogModel) => {
    const [first, ...others] = openers.get(entry.name) ?? []
    for (const resource of others) expand(`Dialog "${entry.name}" on ${resource}`, entry.tree, resource)
    const at = `Dialog "${entry.name}"${first === undefined ? '' : ` on ${first}`}`
    return { ...entry, tree: structure(at, entry.tree, expand(at, entry.tree, first), dialogProblems) }
  }
  // A create page holds no record yet, so its uses sit in its form alone
  const view = (entry: ViewModel): ViewModel => {
    const layout = withTrees(entry.layout, (tree) => expand(`View "${entry.resource}" blocks`, tree, entry.resource))
    // A list page holds no record of its own, so its named trees sit in the page
    const listPage = entry.listPage && { listPage: expand(`View "${entry.resource}" listPage`, entry.listPage) }
    const recordPage = entry.recordPage && { recordPage: expand(`View "${entry.resource}" recordPage`, entry.recordPage, entry.resource) }
    const createPage = entry.createPage && { createPage: expand(`View "${entry.resource}" createPage`, entry.createPage) }
    // A card's tree draws in the card's record
    const card = (tree: BlockElementModel) => expand(`View "${entry.resource}" card`, tree, entry.resource)
    const lists = { ...(entry.list && { list: withCardTrees(entry.list, card) }), ...(entry.lists && { lists: entry.lists.map((named) => (named.list ? { ...named, list: withCardTrees(named.list, card) } : named)) }) }
    const record = entry.record && 'tree' in entry.record ? { ...entry.record, tree: expand(`View "${entry.resource}" focus tree`, entry.record.tree, entry.resource) } : entry.record
    // A frame's fallback draws in its place: a field's in the field's record, a list's outside any record
    const framed = mapFrameSlots({ ...entry, ...lists }, (element, root) => expand(`View "${entry.resource}" frame`, element, root))
    const expanded = { ...framed, layout, ...listPage, ...recordPage, ...createPage, ...(record && { record }) }
    return withNavs(expanded, (nav) => (nav.recent?.row ? { ...nav, recent: { ...nav.recent, row: expand(`View "${entry.resource}" nav.recent.row`, nav.recent.row, entry.resource) } } : nav))
  }
  // The shell's trees place its own actions by name, as a page's place its own
  const shellActions = new Set(config.shell.actions.map((action) => action.name))
  const expanded: ConfigTrees = {
    pages: config.pages.map(page),
    account: page(config.account),
    dialogs: config.dialogs.map(dialog),
    views: config.views.map(view),
    ...(config.forms && { forms: config.forms.map((entry) => (entry.layout ? { ...entry, layout: expand(`Form template "${entry.name}"`, entry.layout) } : entry)) }),
    documents: config.documents.map((entry) => ({ ...entry, tree: expand(`Document "${entry.name}"`, entry.tree, entry.resource) })),
    shell: {
      ...config.shell,
      topBar: config.shell.topBar.map((tree) => structure('Shell topBar', tree, expand('Shell topBar', tree), (tree) => structureProblems(tree, undefined, { slot: true, pageActions: shellActions }))),
      topBarEnd: (config.shell.topBarEnd ?? []).map((tree) => structure('Shell topBarEnd', tree, expand('Shell topBarEnd', tree), (tree) => structureProblems(tree, undefined, { slot: true, pageActions: shellActions }))),
      banner: config.shell.banner.map((tree) => structure('Shell banner', tree, expand('Shell banner', tree), (tree) => structureProblems(tree, undefined, { slot: true, pageActions: shellActions }))),
    },
  }
  if (problems.length > 0) throw new Error(`The named trees do not fit where they are used:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
  return expanded
}
