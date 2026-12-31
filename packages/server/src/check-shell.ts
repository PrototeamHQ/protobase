import { sampledReadFilterErrors } from '@protobase/layout'
import { bottomBarErrors, type BottomBarModel, type UserMenuModel, type ViewModel } from '@protobase/schema'
import { navEntries, navRecentErrors, navStartErrors } from '@protobase/schema/internal'
import type { Registry } from './registry'

/** Fails at startup when a sidebar group, a start record or a user menu entry does not fit the resources, instead of on the first page load. */
export const checkShell = (registry: Registry, views: ViewModel[], userMenu: UserMenuModel | undefined, pages: readonly string[] = []) => {
  const models = Object.fromEntries(registry.entries.map((entry) => [entry.name, entry.model]))
  for (const view of views) {
    const entry = registry.find(view.resource)
    if (!entry) continue
    // A sidebar group's marks may read reader fields, which its list read asks for like any field
    const readers = { ...entry.model, fields: { ...entry.model.fields, ...entry.model.readers } }
    for (const { list, entry: { nav } } of navEntries(view)) {
      if (!nav?.recent) continue
      const own = navRecentErrors(nav.recent, readers)
      const errors = own.length > 0 ? own : sampledReadFilterErrors(models, entry.model, nav.recent.filter ?? '').map((error) => `filter: ${error}`)
      if (errors.length > 0) throw new Error(`View "${view.resource}"${list === undefined ? '' : ` list "${list}"`}: nav.recent ${errors.join('; ')}`)
    }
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
