import { createContext, useContext } from 'react'

// Where an `Action` block that says itself how its run went hears it: its button's runner hands a failure, or a run
// that succeeded, here instead of to a toast. Each answers whether the block took it.

type ActionOutcome = { failed?: (error: unknown) => boolean; ran?: () => boolean }

const ActionOutcomeContext = createContext<ActionOutcome | undefined>(undefined)

export const ActionOutcomeProvider = ActionOutcomeContext.Provider

/** Hands how a run went to the `Action` block around the button, if it says so itself; whether it did. */
export const useActionOutcome = () => {
  const outcome = useContext(ActionOutcomeContext)
  return { failed: (error: unknown) => outcome?.failed?.(error) ?? false, ran: () => outcome?.ran?.() ?? false }
}
