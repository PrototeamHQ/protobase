import { useCallback, useMemo, type AnchorHTMLAttributes } from 'react'
import { appPath, readAppPath, type AppAddress } from '@protobase/schema'
import { useIsXs } from '../lib/use-media-query'
import { changedList, currentAddress, listDefaults, listedResource, type ListChange } from './current-address'
import { useAdminMeta } from './meta-gate'
import { Link, useRouter, type NavigateOptions } from './router'

export type { CurrentAddress, ListAddress, ListChange } from './current-address'

/**
 * The app's address as logical values, and the ways to change it: `set` changes the list in place, `listTo` is the
 * list after a change for a link to it, `go` moves to
 * another address, `href` is an address for an `<a href>`, `open` follows such an href and `back` goes back to one,
 * as the browser's Back where `backIsHistory` says the entry behind is that page.
 * Every component reads and writes the address through this hook, never the query string or a path of its own.
 */
export const useAppAddress = () => {
  const { path, params, basePath, navigate, back: backTo, backIsHistory: isHistory } = useRouter()
  const { pages, resources, views } = useAdminMeta()
  const xs = useIsXs()
  const pageNames = useMemo(() => new Set(Object.keys(pages)), [pages])
  const query = params.toString()
  const read = useMemo(() => readAppPath(query ? `${path}?${query}` : path, pageNames), [path, query, pageNames])
  const defaults = useCallback(
    (resource: string, list?: string) => {
      const listed = listedResource(resources, views, resource, list)
      return listDefaults(listed.model, listed.view, xs)
    },
    [resources, views, xs],
  )
  const address = useMemo(() => currentAddress(read, defaults), [read, defaults])

  const go = useCallback((to: AppAddress, options?: NavigateOptions) => navigate(appPath(to), options), [navigate])

  const listTo = useCallback(
    (change: ListChange) => {
      if (read?.kind !== 'list') throw new Error('listTo and set change the list the app shows; use go to move to another address')
      return changedList(read, change, defaults(read.resource, read.list))
    },
    [read, defaults],
  )

  const set = useCallback((change: ListChange) => go(listTo(change), { replace: true }), [listTo, go])

  const href = useCallback((to: AppAddress) => appPath(to, basePath), [basePath])

  // The shell's links carry the base path, as hrefs must; the router takes the path below it.
  const below = useCallback((target: string) => (target.startsWith(`${basePath}/`) ? target.slice(basePath.length) : target), [basePath])
  const open = useCallback((target: string, options?: NavigateOptions) => navigate(below(target), options), [below, navigate])
  const back = useCallback((target: string) => backTo(below(target)), [below, backTo])
  const backIsHistory = useCallback((target: string) => isHistory(below(target)), [below, isHistory])

  return { address, set, listTo, go, href, open, back, backIsHistory }
}

/** A link to an address in the app: an ordinary anchor that the router follows without reloading the page. */
export const AppLink = ({ to, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { to: AppAddress; replace?: boolean }) => <Link to={appPath(to)} {...rest} />
