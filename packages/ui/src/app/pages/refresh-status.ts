import { createContext, useContext } from 'react'

// How the `Refresh`es inside a block stand, for a corner notice that spins while they read again, goes once they
// settle, and stays when they ran out.

/** How a bounded `Refresh` stands: reading again, ended because `until` held, or ended because it ran out of reads. */
export type RefreshState = 'reading' | 'held' | 'ranOut'

/** Hears how each `Refresh` inside it stands, by an id of its own. */
export type RefreshStatus = { report: (id: string, state: RefreshState | undefined) => void }

const RefreshStatusContext = createContext<RefreshStatus | undefined>(undefined)

export const RefreshStatusProvider = RefreshStatusContext.Provider

/** The block that hears how the `Refresh`es inside it stand, if any. */
export const useRefreshStatus = () => useContext(RefreshStatusContext)
