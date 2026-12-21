import type { FlowAnswers } from '../dialogs/flow-steps'
import { createContext, useContext } from 'react'

// Where an `Action` block that says itself how its run went hears it: its button's runner hands a failure, or a run
// that succeeded, with the action's label and whether it is `quiet`, here instead of to a toast. Each answers whether the block took it. `busy`
// hears a run start and end, for an `ActionGroup` that holds its other buttons meanwhile.

/** A run that succeeded: the action's label, whether it is `quiet`, saying nothing of its success, and what a flow's calls answered. */
export type ActionRan = { label: string; quiet: boolean; answers?: FlowAnswers }

type ActionOutcome = { failed?: (error: unknown) => boolean; ran?: (run: ActionRan) => boolean; busy?: (running: boolean) => void }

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
  return { failed: (error: unknown) => outcome?.failed?.(error) ?? false, ran: (run: ActionRan) => outcome?.ran?.(run) ?? false, busy: (running: boolean) => outcome?.busy?.(running) }
}
