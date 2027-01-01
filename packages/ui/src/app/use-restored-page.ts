import { useEffect, useRef } from 'react'
import type { AuthSession } from '@protobase/client'
import { cacheOwner } from '../auth/cache-owner'
import { originReader } from './page-origin'
import { useRouter } from './router'

/** Who reads now, as the server says: the one answer that is right when another tab signed out or switched. */
export const readerNow = async (session: Pick<AuthSession, 'session'> & { organizations: Pick<AuthSession['organizations'], 'current'> }, withOrganizations: boolean) => {
  const user = await session.session()
  const owner = cacheOwner(user ? { kind: 'signed-in', user } : { kind: 'visitor' })
  if (!user || !withOrganizations) return originReader(owner, 'none')
  const { organization } = await session.organizations.current()
  return originReader(owner, { id: organization?.id })
}

/** Hides everything on the page, which keeps its state and scroll position; returns how to show it again. */
const hidePage = () => {
  const sheet = new CSSStyleSheet()
  sheet.replaceSync('*, *::before, *::after, *::backdrop { visibility: hidden !important }')
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
  return () => {
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((each) => each !== sheet)
  }
}

/**
 * A page the back-forward cache brings back shows what it did when it was left, to whoever is at the browser now. It
 * stays hidden until `ask` says who that is: for `reader`, whom it was drawn for, it shows as it was, unsaved input
 * included; for anyone else, and when the server cannot say, it loads afresh.
 */
export const useRestoredPage = (reader: string | undefined, ask: () => Promise<string | undefined>) => {
  const { reloadNow } = useRouter()
  const latest = useRef({ reader, ask })
  latest.current = { reader, ask }
  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      const show = hidePage()
      const drawnFor = latest.current.reader
      latest.current.ask().then((now) => (now !== undefined && now === drawnFor ? show() : reloadNow()), reloadNow)
    }
    window.addEventListener('pageshow', onShow)
    return () => window.removeEventListener('pageshow', onShow)
  }, [reloadNow])
}
