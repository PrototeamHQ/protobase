import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type AnchorHTMLAttributes, type ReactNode } from 'react'
import { guarded } from '../lib/guarded'
import { Button } from '../primitives/button'
import { Dialog } from '../primitives/dialog'
import { RouteLink } from '../primitives/route-link'
import { text as appText } from './messages'
import { useGuardedParams } from './guarded-params'
import { leavesPage } from './leaves-page'
import { followLink, pendingLink, type NavigateOptions, type PendingLink } from './pending-link'
import { originOf, type PageOrigin, type TrailFromHere } from './page-origin'
import { createPageOrigins } from './page-origins'
import { createPagePlaces } from './page-places'
import { restoreScroll } from './restore-scroll'

type RouterValue = {
  /** Path below the base path, always starting with `/`. */
  path: string
  params: URLSearchParams
  basePath: string
  /** The id of this page's entry in the tab's history: Back and Forward return to the same id, a reload keeps it. */
  entry: string
  /** The trail to the page this entry was opened from, and whose it is; none on a direct visit. Read with `useOpenedFrom`. */
  origin: PageOrigin | undefined
  /** Names the page shown, for the origin of the entries opened from it. Used by `useTrailFromHere`. */
  nameTrail: (here: TrailFromHere | undefined) => void
  /** Erases the stored origins of anyone but `reader`, or all of them without one. */
  keepOriginsOf: (reader: string | undefined) => void
  /**
   * Moves to a path below the base path, as `appPath` writes it. `keepScroll` starts the new entry where the page is
   * scrolled now, for a change within the page, such as a choice its address holds, instead of at the top.
   */
  navigate: (to: string, options?: NavigateOptions) => void
  /** Goes back to a path below the base path: as the browser's Back when the page before is that path, else as `navigate`. */
  back: (to: string) => void
  /** Whether `back` to that path takes the browser's Back: whether the entry behind this one in history is that page. */
  backIsHistory: (to: string) => boolean
  /**
   * Asks to be told before the page changes, or one of the page parameters `params` whose content the guard sits in,
   * but for a move between paths at or below `within`, a path below the base path; returns how to stop asking. Used by
   * `useNavigationGuard`.
   */
  registerGuard: (kind?: GuardKind, params?: readonly string[], within?: string) => () => void
  /** Reloads the page, asking first while a guard holds unsaved changes. */
  reload: () => void
  /** Whether the person chose to reload despite unsaved changes, so the page leaves without asking again. */
  reloadConfirmed: () => boolean
  /** Opens another site in this tab without asking, for a draft that the address the site sends the person back to keeps. */
  leaveFor: (href: string) => void
  /** Whether a guard holds unsaved changes, so leaving the page would ask first. */
  holdsChanges: () => boolean
}

/**
 * What leaving the page does to the input a guard holds: `draft-kept` when this browser keeps it, as a record's draft,
 * `input-lost` when it is gone.
 */
export type GuardKind = 'draft-kept' | 'input-lost'

export type { NavigateOptions }

const RouterContext = createContext<RouterValue | null>(null)

export const useRouter = () => {
  const value = useContext(RouterContext)
  if (!value) throw new Error('useRouter must be used inside Router')
  return value
}

export type RouterProps = {
  basePath?: string
  /** Keeps the location in memory instead of the address bar, for Storybook and tests. */
  initialUrl?: string
  children: ReactNode
}

const browserUrl = () => `${window.location.pathname}${window.location.search}`

/** A change of page waiting for the person's answer; `inputLost` when a guard's input would be gone, not kept. */
type Pending = (PendingLink | { kind: 'history'; delta: number } | { kind: 'reload' }) & { inputLost: boolean }

const pathOf = (url: string) => new URL(url, 'http://local').pathname

/**
 * `protobasePrevious` is the path of the page this entry was opened from, and `protobasePreviousEntry` that page's entry,
 * so going back to it can take the browser's Back. Nothing here can be cleared when someone signs out, so it holds no
 * filters or titles: an entry's origin is kept by its id, in `createPageOrigins`.
 */
type HistoryState = { protobaseIndex?: number; protobaseEntry?: string; protobasePrevious?: string; protobasePreviousEntry?: string }
const historyState = () => (window.history.state as HistoryState | null) ?? {}

/** Our place in the browser history, so a back or forward press can be told apart and, if needed, undone. */
const historyIndex = () => historyState().protobaseIndex ?? 0

const newEntry = () => Math.random().toString(36).slice(2)

/** The id of the current history entry, given one if it has none yet, as an entry pushed before the app started. */
const historyEntry = () => {
  const state = historyState()
  if (state.protobaseEntry) return state.protobaseEntry
  const entry = newEntry()
  window.history.replaceState({ ...state, protobaseEntry: entry }, '')
  return entry
}

const noStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} }

export const Router = ({ basePath = '', initialUrl, children }: RouterProps) => {
  const memory = initialUrl !== undefined
  const [{ places, origins }] = useState(() => {
    const storage = memory ? noStorage : (guarded(() => window.sessionStorage, undefined) ?? noStorage)
    return { places: createPagePlaces(storage), origins: createPageOrigins(storage) }
  })
  const [page, setPage] = useState(() => {
    const entry = memory ? newEntry() : historyEntry()
    return { url: initialUrl ?? browserUrl(), entry, origin: origins.originOf(entry) }
  })
  const guards = useRef(new Map<symbol, { kind: GuardKind; params: readonly string[]; within?: string }>())
  const losesInput = () => [...guards.current.values()].some((guard) => guard.kind === 'input-lost')
  const current = useRef(page)
  current.current = page
  // Each entry's URL as this page last saw it: an entry replaced since another was opened from it no longer leads back there
  const entryUrls = useRef(new Map<string, string>())
  entryUrls.current.set(page.entry, page.url)
  const trailFromHere = useRef<TrailFromHere | undefined>(undefined)
  const nameTrail = useCallback((here: TrailFromHere | undefined) => void (trailFromHere.current = here), [])
  const keepOriginsOf = useCallback(
    (reader: string | undefined) => {
      if (reader === undefined) origins.clear()
      // The addresses another reader's entries had are theirs too, and `back` leads to one only when it knows it
      if (reader === undefined || origins.keepOnly(reader)) entryUrls.current = new Map([[current.current.entry, current.current.url]])
      setPage((shown) => (shown.origin && shown.origin.reader !== reader ? { ...shown, origin: undefined } : shown))
    },
    [origins],
  )
  const position = useRef(memory ? 0 : historyIndex())
  const undoing = useRef(false)
  const proceeding = useRef(false)
  // A Leave pressed before the step back has landed: the browser drops a traversal asked for while another is under way.
  const leaveAfterUndo = useRef<number | undefined>(undefined)
  const reloading = useRef(false)
  const [pending, setPending] = useState<Pending>()
  // Where the page being left was scrolled, read before the next page is drawn and changes it
  const rememberScroll = useCallback(() => places.save(current.current.entry, window.scrollY), [places])

  // A new page starts at the top, and one gone back or forward to where it was left. The browser's own restoring cannot:
  // a pushed entry keeps the scroll position, and a traversal restores it before the page it returns to is drawn.
  useLayoutEffect(() => restoreScroll(places.placeOf(page.entry)), [places, page.entry])

  // In the commit, so a page opened before passive effects run is not stamped with this entry's place in history
  useLayoutEffect(() => {
    if (memory) return
    window.history.scrollRestoration = 'manual'
    window.history.replaceState({ ...historyState(), protobaseIndex: position.current, protobaseEntry: current.current.entry }, '')
    // A reload or a discarded tab comes back to where the page was
    const persist = () => {
      rememberScroll()
      places.persist()
    }
    const hidden = () => document.visibilityState === 'hidden' && persist()
    window.addEventListener('pagehide', persist)
    document.addEventListener('visibilitychange', hidden)
    const onPop = () => {
      const next = historyIndex()
      if (undoing.current) {
        undoing.current = false
        position.current = next
        if (leaveAfterUndo.current !== undefined) window.history.go(leaveAfterUndo.current)
        leaveAfterUndo.current = undefined
        return
      }
      const delta = next - position.current
      if (!proceeding.current && guards.current.size > 0 && leavesPage(current.current.url, browserUrl(), guards.current.values())) {
        // The browser has already moved; step back to where the person was and ask.
        undoing.current = true
        window.history.go(-delta)
        setPending({ kind: 'history', delta, inputLost: losesInput() })
        return
      }
      proceeding.current = false
      position.current = next
      rememberScroll()
      const entry = historyEntry()
      setPage({ url: browserUrl(), entry, origin: origins.originOf(entry) })
    }
    window.addEventListener('popstate', onPop)
    const onShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      // Built for someone who has since signed out or switched: start afresh, without what this page holds of theirs
      if (!origins.resume()) {
        reloading.current = true
        return window.location.reload()
      }
      setPage((shown) => ({ ...shown, origin: origins.originOf(shown.entry) }))
    }
    window.addEventListener('pageshow', onShow)
    return () => {
      window.removeEventListener('popstate', onPop)
      window.removeEventListener('pageshow', onShow)
      window.removeEventListener('pagehide', persist)
      document.removeEventListener('visibilitychange', hidden)
    }
  }, [memory, rememberScroll, places, origins])

  const go = useCallback(
    (full: string, replace: boolean, keepScroll = false) => {
      const entry = replace ? current.current.entry : newEntry()
      // The stored origin, not the drawn page's: a redirect to sign in, right after signing out cleared it, would store it again
      origins.save(entry, originOf(full, replace, { url: current.current.url, here: trailFromHere.current, origin: origins.originOf(current.current.entry) }))
      if (!memory) {
        position.current += replace ? 0 : 1
        const state = historyState()
        const previous = replace ? { protobasePrevious: state.protobasePrevious, protobasePreviousEntry: state.protobasePreviousEntry } : { protobasePrevious: pathOf(current.current.url), protobasePreviousEntry: current.current.entry }
        window.history[replace ? 'replaceState' : 'pushState']({ protobaseIndex: position.current, protobaseEntry: entry, ...previous }, '', full)
      }
      rememberScroll()
      if (keepScroll) places.save(entry, window.scrollY)
      entryUrls.current.set(entry, full)
      setPage({ url: full, entry, origin: origins.originOf(entry) })
    },
    [memory, rememberScroll, places, origins],
  )

  const navigate = useCallback(
    (to: string, options?: NavigateOptions) => {
      const link = pendingLink(`${basePath}${to}`, options)
      if (guards.current.size > 0 && leavesPage(current.current.url, link.full, guards.current.values())) return setPending({ ...link, inputLost: losesInput() })
      followLink(link, go)
    },
    [basePath, go],
  )

  // The entry behind this one is the page it was opened from, which each entry holds (`protobasePrevious`), at the URL
  // that entry has now where this page saw it change. Its path alone could lead to another reader's filters, so it counts
  // only with this entry's origin, which is this reader's. A target with filters is that page only with the same ones.
  const backIsHistory = useCallback(
    (to: string) => {
      if (memory) return false
      const state = historyState()
      const seen = state.protobasePreviousEntry && entryUrls.current.get(state.protobasePreviousEntry)
      const previous = seen ?? (origins.originOf(current.current.entry) && state.protobasePrevious)
      const target = `${basePath}${to}`
      if (previous === undefined || pathOf(previous) !== pathOf(target)) return false
      return !seen || !target.includes('?') || seen === target
    },
    [memory, basePath, origins],
  )

  const back = useCallback(
    (to: string) => {
      if (backIsHistory(to)) return window.history.back()
      navigate(to)
    },
    [backIsHistory, navigate],
  )

  const registerGuard = useCallback(
    (kind: GuardKind = 'draft-kept', params: readonly string[] = [], within?: string) => {
      const token = Symbol('guard')
      guards.current.set(token, { kind, params, ...(within !== undefined && { within: `${basePath}${within}` }) })
      return () => void guards.current.delete(token)
    },
    [basePath],
  )

  const reload = useCallback(() => {
    if (guards.current.size > 0) return setPending({ kind: 'reload', inputLost: losesInput() })
    window.location.reload()
  }, [])

  const reloadConfirmed = useCallback(() => reloading.current, [])
  const leaveFor = useCallback((href: string) => {
    reloading.current = true
    window.location.assign(href)
  }, [])
  const holdsChanges = useCallback(() => guards.current.size > 0, [])

  const leave = () => {
    if (!pending) return
    setPending(undefined)
    if (pending.kind === 'link') return followLink(pending, go)
    if (pending.kind === 'reload') {
      reloading.current = true
      return window.location.reload()
    }
    proceeding.current = true
    if (undoing.current) leaveAfterUndo.current = pending.delta
    else window.history.go(pending.delta)
  }

  const value = useMemo<RouterValue>(() => {
    const parsed = new URL(page.url, 'http://local')
    const path = parsed.pathname.slice(basePath.length) || '/'
    return {
      path,
      params: parsed.searchParams,
      basePath,
      entry: page.entry,
      origin: page.origin,
      nameTrail,
      keepOriginsOf,
      navigate,
      back,
      backIsHistory,
      registerGuard,
      reload,
      reloadConfirmed,
      leaveFor,
      holdsChanges,
    }
  }, [page, basePath, nameTrail, keepOriginsOf, navigate, back, backIsHistory, registerGuard, reload, reloadConfirmed, leaveFor, holdsChanges])

  return (
    <RouterContext.Provider value={value}>
      {children}
      {pending?.kind === 'reload' && (
        <Dialog
          title={appText('reloadTitle')}
          description={appText(pending.inputLost ? 'reloadInputLost' : 'reloadDraftKept')}
          onClose={() => setPending(undefined)}
          actions={
            <>
              <Button onClick={() => setPending(undefined)}>{appText('keepEditing')}</Button>
              <Button variant="primary" onClick={leave}>
                {appText('reload')}
              </Button>
            </>
          }
        />
      )}
      {pending && pending.kind !== 'reload' && (
        <Dialog
          title={appText('leaveTitle')}
          description={appText(pending.inputLost ? 'leaveInputLost' : 'leaveDescription')}
          onClose={() => setPending(undefined)}
          actions={
            <>
              <Button onClick={() => setPending(undefined)}>{appText('stay')}</Button>
              <Button variant="primary" onClick={leave}>
                {appText('leave')}
              </Button>
            </>
          }
        />
      )}
    </RouterContext.Provider>
  )
}

/** A link to a path below the base path, as `appPath` writes it, that the router follows without reloading the page. */
export const Link = ({ to, replace, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string; replace?: boolean }) => {
  const { navigate, basePath } = useRouter()
  return <RouteLink to={{ href: `${basePath}${to}`, onFollow: () => navigate(to, { replace }) }} {...rest} />
}

/**
 * While `active`, leaving the page asks first (in-app links, a reload and closing the tab), and so does changing a page
 * parameter whose content it sits in (`GuardedParams`); a move between paths at or below `within` stays.
 */
export const useNavigationGuard = (active: boolean, kind: GuardKind = 'draft-kept', { within }: { within?: string } = {}) => {
  const { registerGuard, reloadConfirmed } = useRouter()
  const params = useGuardedParams()
  useEffect(() => (active ? registerGuard(kind, params, within) : undefined), [active, kind, params, within, registerGuard])
  useEffect(() => {
    if (!active) return
    const warn = (event: BeforeUnloadEvent) => {
      if (!reloadConfirmed()) event.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [active, reloadConfirmed])
}
