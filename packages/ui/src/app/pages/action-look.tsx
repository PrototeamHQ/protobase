import { createContext, useContext } from 'react'

/**
 * How an `Action` block draws its button: `size` `md` full size rather than small, the default; `spinner` `false`
 * holds it while it runs with no spinner.
 */
type ActionLook = { size: 'sm' | 'md'; spinner: boolean; pressable?: boolean }

const ActionLookContext = createContext<ActionLook>({ size: 'sm', spinner: true })

export const ActionLookProvider = ActionLookContext.Provider

/** How the `Action` block around a button draws it. */
export const useActionLook = () => useContext(ActionLookContext)

/** A button's props while it runs: busy with a spinner, only held where the block says no spinner, or nothing where it stays pressable. */
export const runningProps = (look: ActionLook, running: boolean) => {
  // One that stays pressable says nothing new while it runs, as a Try again pressed again does not
  if (look.pressable === true) return {}
  if (look.spinner) return { loading: running }
  return running ? { disabled: true } : {}
}
