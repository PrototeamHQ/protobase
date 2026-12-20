import { createContext, useContext } from 'react'

// Where an `Action` block that shows its own failure hears it: its button's runner hands the failure here instead of
// to a toast. It answers whether it took the failure.

type ActionFailure = (error: unknown) => boolean

const ActionFailureContext = createContext<ActionFailure | undefined>(undefined)

export const ActionFailureProvider = ActionFailureContext.Provider

/** Hands a failure to the `Action` block around the button, if it shows its own; whether it did. */
export const useActionFailure = () => {
  const take = useContext(ActionFailureContext)
  return (error: unknown) => take?.(error) ?? false
}
