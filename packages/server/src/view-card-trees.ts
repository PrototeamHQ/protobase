import { cardTreeFindings, type LayoutNode, type PageCheckInput } from '@protobase/layout'
import type { ListModel, ViewModel } from '@protobase/schema'

// A card's block tree (`d.cards(fields, { card: <tree> })`, `d.board(fields, { card: <tree> })`) is checked against its
// resource when the server starts. `/meta` does not carry it (`view-access.ts`).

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
