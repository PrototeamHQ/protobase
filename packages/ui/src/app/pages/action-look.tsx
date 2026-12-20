import { createContext, useContext } from 'react'

/**
 * How an `Action` block draws its button: `size` `md` full size rather than small, the default; `spinner` `false`
 * holds it while it runs with no spinner.
 */
type ActionLook = { size: 'sm' | 'md'; spinner: boolean }

const ActionLookContext = createContext<ActionLook>({ size: 'sm', spinner: true })

export const ActionLookProvider = ActionLookContext.Provider

/** How the `Action` block around a button draws it. */
export const useActionLook = () => useContext(ActionLookContext)

/** A button's props while it runs: busy with a spinner, or only held where the block says no spinner. */
export const runningProps = (look: ActionLook, running: boolean) => (look.spinner ? { loading: running } : running ? { disabled: true } : {})
