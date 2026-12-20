import { createContext, useContext } from 'react'

/** How an `Action` block draws its button: `size` `md` full size rather than small, the default. */
type ActionLook = { size: 'sm' | 'md' }

const ActionLookContext = createContext<ActionLook>({ size: 'sm' })

export const ActionLookProvider = ActionLookContext.Provider

/** How the `Action` block around a button draws it. */
export const useActionLook = () => useContext(ActionLookContext)
