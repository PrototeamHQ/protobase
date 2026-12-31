import type { DialogModel, LayoutNode, PageModel } from '@protobase/layout'
import type { BlockElementModel, LayoutItemModel, NavModel, ViewModel } from '@protobase/schema'
import { withNavs } from '@protobase/schema/internal'
import { withoutHiddenSlots, type SlotModels } from './hidden-slots'

// Every tree `/meta` serves goes out with each `{{slot}}` of a field its caller may not read emptied (`withoutHiddenSlots`),
// as the pruner leaves out an element whose props it knows name one: the props it does not know name none either.

const emptied = <T extends LayoutNode | BlockElementModel>(tree: T, root: string | undefined, models: SlotModels): T => withoutHiddenSlots(tree as LayoutNode, root, models) as T

/** A page, the account page or one of the shell's, its tree of no record of its own. */
export const pageWithoutHiddenSlots = (page: PageModel, models: SlotModels): PageModel => ({ ...page, tree: emptied(page.tree, undefined, models) })

/** A dialog, its tree in the record of the resource it opens on, none for one on no record. */
export const dialogWithoutHiddenSlots = (dialog: DialogModel, models: SlotModels): DialogModel => ({ ...dialog, tree: emptied(dialog.tree, dialog.resource, models) })

/** The shell's trees, of no record. */
type ShellTrees = { topBar?: Array<{ tree: LayoutNode }>; topBarEnd?: Array<{ tree: LayoutNode }>; banner?: Array<{ tree: LayoutNode }> }

export const shellWithoutHiddenSlots = <S extends ShellTrees>(shell: S, models: SlotModels): S => {
  const trees = <E extends { tree: LayoutNode }>(planned: E[] | undefined) => planned?.map((entry) => ({ ...entry, tree: emptied(entry.tree, undefined, models) }))
  return { ...shell, ...(shell.topBar && { topBar: trees(shell.topBar) }), ...(shell.topBarEnd && { topBarEnd: trees(shell.topBarEnd) }), ...(shell.banner && { banner: trees(shell.banner) }) }
}

const layoutWithout = (layout: readonly LayoutItemModel[], resource: string, models: SlotModels): LayoutItemModel[] =>
  layout.map((item): LayoutItemModel => {
    if (item.kind === 'blocks') return { ...item, tree: emptied(item.tree, resource, models) }
    if (item.kind === 'group' || item.kind === 'tab') return { ...item, items: layoutWithout(item.items, resource, models) } as LayoutItemModel
    return item
  })

/**
 * A view's trees in its record but those `withRecordPage`, `withListPage` and `withCardTrees` empty already: its record
 * page's blocks, the recent records' rows of its sidebar entries and its focus tree.
 */
export const viewWithoutHiddenSlots = (view: ViewModel, models: SlotModels): ViewModel => {
  const nav = (nav: NavModel) => (nav.recent?.row ? { ...nav, recent: { ...nav.recent, row: emptied(nav.recent.row, view.resource, models) } } : nav)
  return {
    ...withNavs(view, nav),
    layout: layoutWithout(view.layout, view.resource, models),
    ...(view.record && 'tree' in view.record && { record: { ...view.record, tree: emptied(view.record.tree, view.resource, models) } }),
  }
}
