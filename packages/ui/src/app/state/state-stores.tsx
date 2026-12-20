import { createContext, useContext, useMemo, type ReactNode } from 'react'
import type { StateStore } from './state-store'

/** The variables whose state a store holds: `@form`'s own state, `@action`, `@read`, `@dialog` and `@theme`. */
export type StateVariable = 'form' | 'action' | 'read' | 'reveal' | 'open' | 'dialog' | 'theme'

export type StateStores = Partial<Record<StateVariable, StateStore>>

const StateStoresContext = createContext<StateStores>({})

/** The stores around a block, the nearest of each variable's: a dialog's form inside a page's, for one. */
export const useStateStores = () => useContext(StateStoresContext)

/** Gives what it holds `stores`, over those around it; each store keeps its identity, so readers subscribe once. */
export const StateStoresProvider = ({ stores, children }: { stores: StateStores; children: ReactNode }) => {
  const around = useStateStores()
  const { form, action, read, reveal, open, dialog, theme } = stores
  const value = useMemo(() => ({ ...around, ...(form && { form }), ...(action && { action }), ...(read && { read }), ...(reveal && { reveal }), ...(open && { open }), ...(dialog && { dialog }), ...(theme && { theme }) }), [around, form, action, read, reveal, open, dialog, theme])
  return <StateStoresContext.Provider value={value}>{children}</StateStoresContext.Provider>
}
