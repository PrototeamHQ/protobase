import { cardTreeFindings, defaultCardTree, pruneCardTree, type CallerAccess, type LayoutNode, type PageCheckInput } from '@protobase/layout'
import type { BlockElementModel, ListDisplayModel, ListModel, ResourceModel, ViewModel } from '@protobase/schema'
import { recordTitleField } from '@protobase/schema/internal'
import { withoutHiddenSlots, type SlotModels } from './hidden-slots'

// A card's block tree (`d.cards(fields, { card: <tree> })`, `d.board(fields, { card: <tree> })`) is checked against its
// resource when the server starts, and pruned for each caller in /meta, as a sidebar row's is. A display without one
// gets the default tree of its slots once, as the server starts, so /meta only prunes it.

// The view's lists, its own and its named ones, each with where it sits for messages
const listsOf = (view: ViewModel): Array<{ at: string; list: ListModel }> => [
  ...(view.list ? [{ at: `View "${view.resource}"`, list: view.list }] : []),
  ...(view.lists ?? []).flatMap((named) => (named.list ? [{ at: `View "${view.resource}" list "${named.name}"`, list: named.list }] : [])),
]

// The default tree of a display without a tree or a component of its own: the built-in card of its slots
const withDefaultTree = (display: ListDisplayModel, model: ResourceModel, view: ViewModel): ListDisplayModel => {
  if (display.kind === 'cards' && display.card === undefined && display.cardTree === undefined) {
    return { ...display, cardTree: defaultCardTree({ ...display, title: display.title ?? recordTitleField(model, view) }) as BlockElementModel }
  }
  if (display.kind === 'board' && display.cardTree === undefined) {
    const { subtitle, badge, meta } = display
    return { ...display, cardTree: defaultCardTree({ title: display.title ?? recordTitleField(model, view), subtitle, badge, meta }) as BlockElementModel }
  }
  return display
}

const withListDefaults = (list: ListModel, model: ResourceModel, view: ViewModel): ListModel =>
  list.displays ? { ...list, displays: list.displays.map((display) => withDefaultTree(display, model, view)) } : list

/**
 * The views with the default card tree on each cards and board display that has no tree of its own and no component:
 * the built-in card of its slots, made once as the server starts.
 */
export const withDefaultCardTrees = (views: readonly ViewModel[], models: Readonly<Record<string, ResourceModel>>): ViewModel[] =>
  views.map((view) => {
    const model = models[view.resource]
    if (!model) return view
    return {
      ...view,
      ...(view.list && { list: withListDefaults(view.list, model, view) }),
      ...(view.lists && { lists: view.lists.map((named) => (named.list ? { ...named, list: withListDefaults(named.list, model, view) } : named)) }),
    }
  })

/** Throws one error listing every problem of the views' card trees. A card reads one record and holds no other, so no name in it is shadowed. */
export const checkCardTrees = (views: readonly ViewModel[], input: PageCheckInput) => {
  const problems = views.flatMap((view) =>
    listsOf(view).flatMap(({ at, list }) =>
      (list.displays ?? []).flatMap((display) => {
        const tree = display.kind === 'cards' || display.kind === 'board' ? display.cardTree : undefined
        return tree ? cardTreeFindings(tree as LayoutNode, view.resource, input).problems.map((problem) => `${at} display "${display.name}" card: ${problem}`) : []
      }),
    ),
  )
  if (problems.length > 0) throw new Error(`The card trees do not match the resources:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
}

// A display's card tree as the caller sees it; without it, when nothing of it is left, the card is the built-in one
const withCardTree = (display: ListDisplayModel, resource: string, access: CallerAccess, all: SlotModels['all']): ListDisplayModel => {
  if ((display.kind !== 'cards' && display.kind !== 'board') || !display.cardTree) return display
  const { cardTree, ...rest } = display
  const pruned = pruneCardTree(cardTree as LayoutNode, resource, access)
  return pruned ? { ...rest, cardTree: withoutHiddenSlots(pruned, resource, { all, readable: access.models }) } : rest
}

const withListCardTrees = (list: ListModel, resource: string, access: CallerAccess, all: SlotModels['all']): ListModel =>
  list.displays ? { ...list, displays: list.displays.map((display) => withCardTree(display, resource, access, all)) } : list

/**
 * A view's card trees as one caller sees them: pruned to what they may read, each gone when nothing of it is left; `all`
 * is every resource's model, in which a slot's field is found.
 */
export const withCardTrees = (view: ViewModel, access: CallerAccess, all: SlotModels['all']): ViewModel => ({
  ...view,
  ...(view.list && { list: withListCardTrees(view.list, view.resource, access, all) }),
  ...(view.lists && { lists: view.lists.map((named) => (named.list ? { ...named, list: withListCardTrees(named.list, view.resource, access, all) } : named)) }),
})
