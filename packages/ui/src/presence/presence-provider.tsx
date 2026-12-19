import { useState, type ReactNode } from 'react'
import { createPresenceStore, PresenceContext } from './presence'

/** The presence store every place that shows presence beneath it reads (see `usePresence`). */
export const PresenceProvider = ({ children }: { children: ReactNode }) => {
  const [store] = useState(createPresenceStore)
  return <PresenceContext.Provider value={store}>{children}</PresenceContext.Provider>
}
