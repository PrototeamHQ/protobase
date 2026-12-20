import { createContext, useContext } from 'react'

// Where an `Action` block that says itself how its run went hears it: its button's runner hands a failure, or a run
// that succeeded with the action's label, here instead of to a toast. Each answers whether the block took it. `busy`
// hears a run start and end, for an `ActionGroup` that holds its other buttons meanwhile.

type ActionOutcome = { failed?: (error: unknown) => boolean; ran?: (label: string) => boolean; busy?: (running: boolean) => void }

const ActionOutcomeContext = createContext<ActionOutcome | undefined>(undefined)

export const ActionOutcomeProvider = ActionOutcomeContext.Provider

const ActionGroupContext = createContext<ActionOutcome | undefined>(undefined)

/** An `ActionGroup`: the line its `Action`s share for what they say none of themselves, and their runs, which hold the others. */
export const ActionGroupProvider = ActionGroupContext.Provider

/** The `ActionGroup` around an `Action`, if any. */
export const useActionGroup = () => useContext(ActionGroupContext)

/** Hands how a run went to the `Action` block around the button, if it says so itself; whether it did. */
export const useActionOutcome = () => {
  const outcome = useContext(ActionOutcomeContext)
  return { failed: (error: unknown) => outcome?.failed?.(error) ?? false, ran: (label: string) => outcome?.ran?.(label) ?? false, busy: (running: boolean) => outcome?.busy?.(running) }
}
