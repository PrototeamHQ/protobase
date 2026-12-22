import type { LayoutItemModel, TabModel } from '@protobase/schema'
import { layoutItems } from '@protobase/schema/internal'

/** The shown layout around its tabs: the items before them, the tabs, and the items after. A view's tabs stand together. */
export const splitTabs = (layout: LayoutItemModel[]) => {
  const first = layout.findIndex((item) => item.kind === 'tab')
  if (first === -1) return { before: layout, tabs: [] as TabModel[], after: [] as LayoutItemModel[] }
  const tabs: TabModel[] = []
  for (const item of layout.slice(first)) {
    if (item.kind !== 'tab') break
    tabs.push(item)
  }
  return { before: layout.slice(0, first), tabs, after: layout.slice(first + tabs.length) }
}

/** The part of a record's address its tabs set: `?tab=<title>`, and the parameters a tab with a `param` opens at. */
export type TabAt = { tab?: string; params?: Readonly<Record<string, string>> }

// The value a tab with a `param` opens at
const valueOf = (tab: TabModel) => tab.value ?? tab.title

/** The tab shown: the one the address names, by its title or its parameter, else the first. */
export const shownTab = (tabs: TabModel[], at: TabAt) => tabs.find((tab) => (tab.param === undefined ? at.tab === tab.title : at.params?.[tab.param] === valueOf(tab))) ?? tabs[0]

/**
 * What the page says when the address names, in a parameter of its tabs, a value none of the tabs `shown` has: the
 * first `gone` of the `declared` tabs of that parameter, shown or not, `{{value}}` filled with that value; none when
 * every named value has its tab.
 */
export const goneTab = (declared: TabModel[], shown: TabModel[], at: TabAt): string | undefined => {
  for (const tab of declared) {
    if (tab.param === undefined || tab.gone === undefined) continue
    const named = at.params?.[tab.param]
    if (named === undefined || shown.some((each) => each.param === tab.param && valueOf(each) === named)) continue
    return tab.gone.replaceAll('{{value}}', named)
  }
  return undefined
}

/**
 * The address part that opens `target` among `tabs`, from `at`: no tab word for the first, which is the default, its
 * title for one without a `param`, its parameter for one with one; the parameters of the other tabs go, the page's other
 * parameters stay.
 */
export const tabAt = (tabs: TabModel[], target: TabModel | undefined, at: TabAt): TabAt => {
  const ofTabs = new Set(tabs.flatMap((tab) => (tab.param === undefined ? [] : [tab.param])))
  const kept = Object.fromEntries(Object.entries(at.params ?? {}).filter(([name]) => !ofTabs.has(name)))
  const params = target && target !== tabs[0] && target.param !== undefined ? { ...kept, [target.param]: valueOf(target) } : kept
  return { ...(target && target !== tabs[0] && target.param === undefined && { tab: target.title }), ...(Object.keys(params).length > 0 && { params }) }
}

const tabFields = (tab: TabModel) => layoutItems(tab.items).flatMap((item) => (item.kind === 'section' ? item.fields : []))

/** The tab to show after a turned-down save: the first that holds a field needing attention, unless the shown one does. */
export const attentionTab = (tabs: TabModel[], shown: TabModel | undefined, needsAttention: (field: string) => boolean) => {
  if (!shown || tabFields(shown).some(needsAttention)) return undefined
  return tabs.find((tab) => tabFields(tab).some(needsAttention))
}
