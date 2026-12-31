import type { NavModel, ViewModel } from './model'

/**
 * The view a list page shows: `view` itself, or, with `list`, the view with that named list's names, nav, help, list,
 * filters and chart in place of its own, and no named lists; none when the view has no list by that name.
 */
export const viewOfList = (view: ViewModel | undefined, list: string | undefined): ViewModel | undefined => {
  if (list === undefined) return view
  const named = view?.lists?.find((entry) => entry.name === list)
  if (!view || !named) return undefined
  const { list: _list, chart: _chart, help: _help, nav: _nav, lists: _lists, names: _names, ...rest } = view
  const { name: _name, ...parts } = named
  return { ...rest, ...parts }
}

/** The view's sidebar entries: its own and its named lists', each as the view of the list it opens, with that list's name. */
export const navEntries = (view: ViewModel): Array<{ list?: string; entry: ViewModel }> => [
  { entry: view },
  ...(view.lists ?? []).map(({ name }) => ({ list: name, entry: viewOfList(view, name)! })),
]

/** The view with the `nav` of each of its sidebar entries, its own and its named lists', as `change` gives it. */
export const withNavs = (view: ViewModel, change: (nav: NavModel) => NavModel): ViewModel => ({
  ...view,
  ...(view.nav && { nav: change(view.nav) }),
  ...(view.lists && { lists: view.lists.map((named) => (named.nav ? { ...named, nav: change(named.nav) } : named)) }),
})
