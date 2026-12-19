import { cardTreeFindings, pruneCardTree, type CallerAccess, type LayoutNode, type PageCheckInput } from '@protobase/layout'
import type { ListDisplayModel, ListModel, ViewModel } from '@protobase/schema'

// A card's block tree (`d.cards(fields, { card: <tree> })`, `d.board(fields, { card: <tree> })`) is checked against its
// resource when the server starts, and pruned for each caller in /meta, as a sidebar row's is.

// The view's lists, its own and its named ones, each with where it sits for messages
const listsOf = (view: ViewModel): Array<{ at: string; list: ListModel }> => [
  ...(view.list ? [{ at: `View "${view.resource}"`, list: view.list }] : []),
  ...(view.lists ?? []).flatMap((named) => (named.list ? [{ at: `View "${view.resource}" list "${named.name}"`, list: named.list }] : [])),
]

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
const withCardTree = (display: ListDisplayModel, resource: string, access: CallerAccess): ListDisplayModel => {
  if ((display.kind !== 'cards' && display.kind !== 'board') || !display.cardTree) return display
  const { cardTree, ...rest } = display
  const pruned = pruneCardTree(cardTree as LayoutNode, resource, access)
  return pruned ? { ...rest, cardTree: pruned } : rest
}

const withListCardTrees = (list: ListModel, resource: string, access: CallerAccess): ListModel =>
  list.displays ? { ...list, displays: list.displays.map((display) => withCardTree(display, resource, access)) } : list

/** A view's card trees as one caller sees them: pruned to what they may read, each gone when nothing of it is left. */
export const withCardTrees = (view: ViewModel, access: CallerAccess): ViewModel => ({
  ...view,
  ...(view.list && { list: withListCardTrees(view.list, view.resource, access) }),
  ...(view.lists && { lists: view.lists.map((named) => (named.list ? { ...named, list: withListCardTrees(named.list, view.resource, access) } : named)) }),
})
