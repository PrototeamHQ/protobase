import { createContext, useContext, type ReactNode } from 'react'

/** How the page loads in full: this page again, or another path of the app, in place of this page in the history with `replace`. */
export type PageLoads = { reload: () => void; load: (path: string, replace: boolean) => void }

// The browser's own, which a story or test may stand in for
const browserLoads: PageLoads = {
  reload: () => window.location.reload(),
  load: (path, replace) => (replace ? window.location.replace(path) : window.location.assign(path)),
}

const PageLoadsContext = createContext<PageLoads>(browserLoads)

/** Loads the page in full, as a flow with `reload` ends. */
export const useReloadPage = () => useContext(PageLoadsContext).reload

/** Loads another path of the app in full, as a go step with `reload` does. */
export const useLoadPage = () => useContext(PageLoadsContext).load

/** Stands in for the browser's loads below it, so a story can see a flow end so without leaving. */
export const ReloadPageProvider = ({ reload, load = () => {}, children }: { reload: () => void; load?: PageLoads['load']; children: ReactNode }) => (
  <PageLoadsContext.Provider value={{ reload, load }}>{children}</PageLoadsContext.Provider>
)
