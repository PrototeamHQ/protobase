import { createContext, useContext, type ReactNode } from 'react'

// How the page loads in full: the browser's own reload, which a story or test may stand in for
const ReloadPage = createContext<() => void>(() => window.location.reload())

/** Loads the page in full, as a flow with `reload` ends. */
export const useReloadPage = () => useContext(ReloadPage)

/** Stands in for the browser's reload below it, so a story can see a flow end so without leaving. */
export const ReloadPageProvider = ({ reload, children }: { reload: () => void; children: ReactNode }) => <ReloadPage.Provider value={reload}>{children}</ReloadPage.Provider>
