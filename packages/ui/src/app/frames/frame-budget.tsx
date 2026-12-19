import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'

/** How many frames one page keeps running at once: a frame past it sleeps and shows its fallback until one stops. */
export const liveFrameLimit = 4

type Budget = { claim: (id: symbol) => void; release: (id: symbol) => void; subscribe: (onChange: () => void) => () => void; awake: (id: symbol) => boolean }

// The frames that asked to run, in the order they asked: the first `limit` of them run
const createBudget = (limit: number): Budget => {
  const waiting: symbol[] = []
  const listeners = new Set<() => void>()
  const changed = () => listeners.forEach((listener) => listener())
  return {
    claim: (id) => {
      if (waiting.includes(id)) return
      waiting.push(id)
      changed()
    },
    release: (id) => {
      const index = waiting.indexOf(id)
      if (index < 0) return
      waiting.splice(index, 1)
      changed()
    },
    subscribe: (onChange) => {
      listeners.add(onChange)
      return () => void listeners.delete(onChange)
    },
    awake: (id) => {
      const index = waiting.indexOf(id)
      return index >= 0 && index < limit
    },
  }
}

const BudgetContext = createContext<Budget | undefined>(undefined)

/** Keeps at most `limit` frames below it running at once, by the order they came into view; one per page. */
export const FrameBudget = ({ limit = liveFrameLimit, children }: { limit?: number; children: ReactNode }) => {
  const budget = useMemo(() => createBudget(limit), [limit])
  return <BudgetContext.Provider value={budget}>{children}</BudgetContext.Provider>
}

/**
 * Whether a frame runs: while it is near the screen (`near`) and among the page's first frames that are. Outside a
 * `FrameBudget` there is no limit.
 */
export const useFrameAwake = (near: boolean) => {
  const budget = useContext(BudgetContext)
  const [id] = useState(() => Symbol('frame'))
  useEffect(() => {
    if (!budget) return
    if (near) budget.claim(id)
    else budget.release(id)
    return () => budget.release(id)
  }, [budget, id, near])
  const awake = useSyncExternalStore(budget?.subscribe ?? noSubscription, () => (budget ? budget.awake(id) : true))
  return near && awake
}

const noSubscription = () => () => {}
