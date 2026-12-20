import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { declaredParams, pageParamValues, type LayoutNode } from '@protobase/layout'
import type { AppAddress } from '@protobase/schema'
import type { RouteTarget } from '../../primitives/route-link'
import { useAppAddress } from '../use-app-address'

/** A change of a page's parameters by name; `undefined` takes one out of the address. */
export type ParamChange = Readonly<Record<string, string | undefined>>

type PageParamsRoute = {
  page: string
  tab?: string
  create?: string
  given: Readonly<Record<string, string>>
  values: Readonly<Record<string, string>>
  /** Chooses a `local` SelectInput's value, which the page holds alone, never its address. */
  choose: (name: string, value: string) => void
}

const PageParamsContext = createContext<PageParamsRoute | null>(null)

const noValues: Readonly<Record<string, string>> = {}

/**
 * The page `name`'s address with the parameters `given` changed by `change`, leaving out each one emptied; for a
 * resource's create page, `create`, its create address with them as its values.
 */
export const pageAddress = (route: Pick<PageParamsRoute, 'page' | 'tab' | 'given' | 'create'>, change: ParamChange = {}): AppAddress => {
  const params = Object.fromEntries(Object.entries({ ...route.given, ...change }).filter((entry): entry is [string, string] => entry[1] !== undefined && entry[1] !== ''))
  const any = Object.keys(params).length > 0
  if (route.create !== undefined) return { kind: 'create', resource: route.create, ...(any && { values: params }) }
  return { kind: 'page', page: route.page, ...(route.tab && { tab: route.tab }), ...(any && { params }) }
}

/** Puts a composed page's parameters around its tree: those its address `given`, and the values its `SelectInput`s hold. */
export const PageParamsProvider = ({ page, tab, create, tree, given = noValues, children }: { page: string; tab?: string; create?: string; tree: LayoutNode; given?: Readonly<Record<string, string>>; children: ReactNode }) => {
  // What the page reads of its address without drawing it holds what it opened with, even once an address notice takes
  // it out of the address, as the page goes on from it, until the address gives it another value
  const [opened] = useState(() => Object.fromEntries(declaredParams(tree).flatMap((name) => (Object.hasOwn(given, name) ? [[name, given[name]!]] : []))))
  // What a `local` SelectInput holds, the page's alone
  const [local, setLocal] = useState<Readonly<Record<string, string>>>({})
  const choose = useCallback((name: string, value: string) => setLocal((current) => ({ ...current, [name]: value })), [])
  const values = useMemo(() => ({ ...pageParamValues(tree, { ...opened, ...given }), ...local }), [tree, given, opened, local])
  const route = useMemo(() => ({ page, ...(tab && { tab }), ...(create && { create }), given, values, choose }), [page, tab, create, given, values, choose])
  return <PageParamsContext.Provider value={route}>{children}</PageParamsContext.Provider>
}

/** The values the page's `SelectInput`s hold, which `@params` reads; none outside a composed page. */
export const usePageParamValues = () => useContext(PageParamsContext)?.values ?? noValues

/** Whether a block sits in a composed page, whose address holds its parameters. */
export const useInComposedPage = () => useContext(PageParamsContext) !== null

/** What a composed page's address holds, as `usePageParams` gives it as `given`; none outside a composed page. */
export const usePageParamsGiven = () => useContext(PageParamsContext)?.given ?? noValues

/**
 * A composed page's parameters as logical values, and links that change them: `values` are its `SelectInput`s', `given`
 * what its address holds, such as the key a block's `select` chose, `linkTo` the page with a change, which keeps
 * where the page is scrolled, and `replace` makes a change in place. Components read and write them through this hook, never the query string.
 */
export const usePageParams = () => {
  const params = usePageParamsIfAny()
  if (!params) throw new Error('A SelectInput and a select render inside a composed page, whose address holds their values')
  return params
}

/** As `usePageParams`, or `undefined` outside a composed page. */
export const usePageParamsIfAny = () => {
  const route = useContext(PageParamsContext)
  const { go, href } = useAppAddress()
  if (!route) return
  const linkTo = (change: ParamChange): RouteTarget => {
    const to = pageAddress(route, change)
    return { href: href(to), onFollow: () => go(to, { keepScroll: true }) }
  }
  // A change the page makes in place, such as a form keeping its answers, which leaves no entry in the history
  const replace = (change: ParamChange) => go(pageAddress(route, change), { replace: true, keepScroll: true })
  return { values: route.values, given: route.given, linkTo, replace, choose: route.choose }
}
