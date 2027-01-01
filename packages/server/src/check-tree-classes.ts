import { unknownClasses, type DialogModel, type LayoutNode, type PageModel, type ShellModel } from '@protobase/layout'
import type { FormTemplateModel, ViewModel } from '@protobase/schema'
import { layoutItems, navEntries } from '@protobase/schema/internal'
import { shellTrees } from './shell/join-shells'
import { mapFrameSlots } from './view-frame-slots'

/** One tree of the app's config, its own and its server plugins' alike, with where it is for an error. */
export type PlacedTree = { at: string; tree: LayoutNode }

// The cards of a list's displays
const cardTrees = (list: ViewModel['list'], where: string): Array<[string, unknown]> =>
  (list?.displays ?? []).map((display): [string, unknown] => [`${where}display "${display.name}" card`, 'cardTree' in display ? display.cardTree : undefined])

// The fallbacks of a view's frames of its slots, a list display's and a field's, which draw where the frame does not
const slotFallbacks = (view: ViewModel): Array<[string, unknown]> => {
  const found: Array<[string, unknown]> = []
  mapFrameSlots(view, (element) => {
    if (element.fallback && element.fallback.length > 0) found.push([`frame <${element.type}> fallback`, { type: 'Box', props: {}, children: element.fallback }])
    return element
  })
  return found
}

// Every tree of a view: its record page's blocks, list, record and create pages, focus tree, sidebar row and cards, its
// named lists' cards too, and its slots' frames' fallbacks
const viewTrees = (view: ViewModel): PlacedTree[] => {
  const at = `View "${view.resource}"`
  const trees: Array<[string, unknown]> = [
    ...layoutItems(view.layout).flatMap((item): Array<[string, unknown]> => (item.kind === 'blocks' ? [['blocks', item.tree]] : [])),
    ['listPage', view.listPage],
    ['recordPage', view.recordPage],
    ['createPage', view.createPage],
    ['focus tree', view.record && 'tree' in view.record ? view.record.tree : undefined],
    ...navEntries(view).map(({ list, entry }): [string, unknown] => [`${list === undefined ? '' : `list "${list}" `}nav.recent.row`, entry.nav?.recent?.row]),
    ...cardTrees(view.list, ''),
    ...(view.lists ?? []).flatMap((named) => cardTrees(named.list, `list "${named.name}" `)),
    ...slotFallbacks(view),
  ]
  return trees.flatMap(([where, tree]) => (tree === undefined ? [] : [{ at: `${at} ${where}`, tree: tree as LayoutNode }]))
}

/** Every tree the shell draws of the app's config: pages, dialogs, views and the shell's own. */
export const configTrees = ({ pages, dialogs, views, forms = [], shell }: { pages: readonly PageModel[]; dialogs: readonly DialogModel[]; views: readonly ViewModel[]; forms?: readonly FormTemplateModel[]; shell: ShellModel }): PlacedTree[] => [
  ...pages.map((page) => ({ at: `Page "${page.name}"`, tree: page.tree as LayoutNode })),
  ...dialogs.map((dialog) => ({ at: `Dialog "${dialog.name}"`, tree: dialog.tree as LayoutNode })),
  ...views.flatMap(viewTrees),
  ...forms.flatMap((form) => (form.layout ? [{ at: `Form template "${form.name}"`, tree: form.layout as LayoutNode }] : [])),
  ...shellTrees(shell).map((entry) => ({ at: 'The shell', tree: entry.tree })),
]

/** What every class an app's tree uses that the shell's stylesheet does not have says: the class, the tree, and the element, in the named tree it came from. */
export const treeClassProblems = (trees: readonly PlacedTree[]): string[] =>
  trees.flatMap(({ at, tree }) => unknownClasses(tree).map(({ name, path }) => `${at}: ${path} uses class "${name}", which the shell's stylesheet does not have`))

/** Stops startup on a class an app's tree uses that the shell's stylesheet does not have: an app ships no CSS of its own. */
export const checkTreeClasses = (trees: readonly PlacedTree[]) => {
  const problems = treeClassProblems(trees)
  if (problems.length > 0) throw new Error(`The app's trees use classes the shell does not have; use the shell's classes, such as those of Protobase's own screens:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
}
