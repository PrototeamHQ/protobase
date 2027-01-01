import { createContext, useContext } from 'react'
import type { Crumb } from './breadcrumb'

/** The title a phone's top bar shows for the page; none on a desktop, whose bar has a trail instead. */
export const BarTitleContext = createContext<string | undefined>(undefined)

/** Whether the top bar already shows `title` as the page's title, so the page need not show it again. */
export const useTitleInBar = (title: string) => useContext(BarTitleContext) === title

/**
 * The title a phone's top bar shows for `trail`: its current page's. None on a desktop, where the bar leads with the
 * app's logo (`logoLeads`), while the page's title loads, or when the trail ends above the page.
 */
export const barTitle = (trail: Crumb[], { desktop, logoLeads }: { desktop: boolean; logoLeads: boolean }) => {
  const last = trail.at(-1)
  if (desktop || logoLeads || last === undefined) return
  if (typeof last === 'string') return last
  return last.above || last.loading ? undefined : last.label
}
