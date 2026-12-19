import { bottomBarErrors, type BottomBarModel, type UserMenuModel, type ViewModel } from '@protobase/schema'
import { navRecentErrors, navStartErrors } from '@protobase/schema/internal'
import type { Registry } from './registry'

/** Fails at startup when a sidebar group, a start record or a user menu entry does not fit the resources, instead of on the first page load. */
export const checkShell = (registry: Registry, views: ViewModel[], userMenu: UserMenuModel | undefined, pages: readonly string[] = []) => {
  for (const view of views) {
    const entry = registry.find(view.resource)
    if (!entry) continue
    // A sidebar group's marks may read reader fields, which its list read asks for like any field
    const readers = { ...entry.model, fields: { ...entry.model.fields, ...entry.model.readers } }
    const errors = view.nav?.recent ? navRecentErrors(view.nav.recent, readers) : []
    if (errors.length > 0) throw new Error(`View "${view.resource}": nav.recent ${errors.join('; ')}`)
    const startErrors = view.nav?.start ? navStartErrors(view.nav.start, entry.model) : []
    if (startErrors.length > 0) throw new Error(`View "${view.resource}": nav.start ${startErrors.join('; ')}`)
  }
  for (const item of userMenu?.items ?? []) {
    if (item.kind === 'resource' && !registry.find(item.resource)) throw new Error(`User menu: resource "${item.resource}" does not exist`)
    if (item.kind === 'page' && !pages.includes(item.page)) throw new Error(`User menu: page "${item.page}" does not exist`)
  }
}

/** Fails at startup when a bottom bar names a resource, page or role the app does not have, or bars share a role. */
export const checkBottomBars = (registry: Registry, bars: BottomBarModel[], pages: readonly string[], roles: readonly string[] | undefined) => {
  const errors = bottomBarErrors(bars, { resources: registry.entries.map((entry) => entry.name), pages, ...(roles && { roles }) })
  if (errors.length > 0) throw new Error(errors.join('; '))
}
